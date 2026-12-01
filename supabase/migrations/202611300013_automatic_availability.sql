begin;

alter table public.clinic_status add column away_until timestamptz;

-- The end of the current shift is available even during a scheduled break.
create function public.clinic_availability_at(p_now timestamptz)
returns table(scheduled_open boolean,shift_end timestamptz)
language sql stable set search_path = '' as $$
  with local_clock as (select p_now at time zone 'Asia/Kolkata' as local_at),
  shift as (
    select c.local_at,h.closes,h.break_start,h.break_end
    from local_clock c
    join public.clinic_hours h on h.weekday = extract(isodow from c.local_at)
    where c.local_at::time >= h.opens and c.local_at::time < h.closes
      and not exists (select 1 from public.clinic_closures b where b.day = c.local_at::date)
  )
  select coalesce((select break_start is null or local_at::time < break_start or local_at::time >= break_end from shift), false),
    (select (local_at::date + closes) at time zone 'Asia/Kolkata' from shift);
$$;

create function public.clinic_live_availability()
returns table(available boolean,away_until timestamptz,can_step_away boolean)
language sql stable security definer set search_path = '' as $$
  select hours.scheduled_open and not coalesce(s.away_until > now(),false),
    case when public.is_clinic_admin() and s.away_until > now() and hours.shift_end is not null
      then least(s.away_until,hours.shift_end) end,
    public.is_clinic_admin() and hours.shift_end is not null
  from public.clinic_status s cross join public.clinic_availability_at(now()) hours where s.id;
$$;

-- Keep the existing push trigger and its cached status in sync.
create function public.sync_clinic_availability() returns void
language plpgsql security definer set search_path = '' as $$
declare hours record;
begin
  select * into strict hours from public.clinic_availability_at(now());
  update public.clinic_status s
  set available = hours.scheduled_open and not coalesce(s.away_until > now(),false),
      updated_at = now()
  where s.id and s.available is distinct from (hours.scheduled_open and not coalesce(s.away_until > now(),false));
end;
$$;

create or replace function public.set_clinic_availability(p_available boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare shift_ends timestamptz;
begin
  if not public.is_clinic_admin() then raise exception 'Doctor access required'; end if;
  if p_available is null then raise exception 'Select an availability status'; end if;
  if not p_available then
    select shift_end into shift_ends from public.clinic_availability_at(now());
    if shift_ends is null then raise exception 'The clinic is outside its scheduled hours'; end if;
  end if;
  update public.clinic_status set away_until = shift_ends where id;
  perform public.sync_clinic_availability();
end;
$$;

-- Existing Cron jobs keep the same entry point.
alter function public.generate_clinic_reminders() rename to generate_clinic_visit_reminders;
revoke all on function public.generate_clinic_visit_reminders() from public,anon,authenticated,service_role;
create function public.generate_clinic_reminders() returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.sync_clinic_availability();
  perform public.generate_clinic_visit_reminders();
end;
$$;
revoke all on function public.generate_clinic_reminders() from public,anon,authenticated;
grant execute on function public.generate_clinic_reminders() to service_role;

revoke all on function public.clinic_availability_at(timestamptz),public.sync_clinic_availability(),
  public.clinic_live_availability() from public,anon,authenticated;
grant execute on function public.clinic_live_availability() to authenticated;
-- The away deadline belongs to the doctor. Keep legacy column access narrow.
revoke select on public.clinic_status from authenticated;
grant select (id,available,updated_at) on public.clinic_status to authenticated;

commit;

begin;
insert into auth.users(id,email) values ('50000000-0000-4000-8000-000000000001','availability-doctor@example.invalid');
delete from public.clinic_admins;
insert into public.clinic_admins values ('50000000-0000-4000-8000-000000000001');

insert into public.clinic_hours(weekday,opens,closes,duration,break_start,break_end)
values (1,'16:30','21:30',30,'18:00','18:30')
on conflict (weekday) do update set opens=excluded.opens,closes=excluded.closes,
  break_start=excluded.break_start,break_end=excluded.break_end;
delete from public.clinic_closures where day = '2026-11-30';

do $$
begin
  if (select scheduled_open from public.clinic_availability_at('2026-11-30 16:29+05:30'))
    or not (select scheduled_open from public.clinic_availability_at('2026-11-30 16:30+05:30'))
    or (select scheduled_open from public.clinic_availability_at('2026-11-30 18:00+05:30'))
    or not (select scheduled_open from public.clinic_availability_at('2026-11-30 18:30+05:30'))
    or (select scheduled_open from public.clinic_availability_at('2026-11-30 21:30+05:30'))
  then raise exception 'Incorrect automatic shift or break boundary'; end if;
end;
$$;

insert into public.clinic_closures(day,reason) values ('2026-11-30','Synthetic closure');
do $$
begin
  if (select scheduled_open from public.clinic_availability_at('2026-11-30 19:00+05:30')) then
    raise exception 'Availability ignored a closure';
  end if;
end;
$$;

delete from public.clinic_closures where day = (now() at time zone 'Asia/Kolkata')::date;
insert into public.clinic_hours(weekday,opens,closes,duration)
values (extract(isodow from now() at time zone 'Asia/Kolkata'),'00:00','24:00',30)
on conflict (weekday) do update set opens = '00:00',closes = '24:00',break_start = null,break_end = null;

set local role authenticated;
select set_config('request.jwt.claim.sub','50000000-0000-4000-8000-000000000001',true);
do $$
begin
  perform public.set_clinic_availability(false);
  if not exists (select 1 from public.clinic_live_availability() where not available and away_until > now()) then
    raise exception 'Doctor away override did not take effect';
  end if;
  perform public.set_clinic_availability(true);
  if not exists (select 1 from public.clinic_live_availability() where available and away_until is null) then
    raise exception 'Returning did not resume automatic availability';
  end if;
end;
$$;

reset role;
update public.clinic_status set away_until = now() - interval '1 second' where id;
set local role authenticated;
select set_config('request.jwt.claim.sub','50000000-0000-4000-8000-000000000002',true);
do $$
begin
  if not exists (select 1 from public.clinic_live_availability() where available and away_until is null and not can_step_away) then
    raise exception 'Expired override still affected status';
  end if;
  begin
    perform public.set_clinic_availability(false);
    raise exception 'Patient was allowed to override availability' using errcode = 'XX000';
  exception when raise_exception then null;
  end;
end;
$$;
rollback;

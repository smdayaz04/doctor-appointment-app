begin;

alter table public.clinic_notices drop constraint clinic_notices_kind_check;
alter table public.clinic_notices add constraint clinic_notices_kind_check
  check (kind in ('booked','rescheduled','cancelled','reminder'));
create unique index clinic_one_hour_notice on public.clinic_notices (appointment_id, starts_at)
  where kind = 'reminder';

create table public.clinic_push_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique check (length(endpoint) <= 2048),
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{87}$'),
  auth_key text not null check (auth_key ~ '^[A-Za-z0-9_-]{22}$'),
  availability boolean not null default true
);
create index clinic_push_devices_user on public.clinic_push_devices (user_id);

create table public.clinic_push_jobs (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.clinic_push_devices(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  appointment_id uuid references public.clinic_appointments(id) on delete cascade,
  starts_at timestamptz,
  for_doctor boolean not null,
  kind text not null check (kind in ('booked','rescheduled','cancelled','reminder','available')),
  next_attempt timestamptz not null default now(),
  expires_at timestamptz not null,
  attempts integer not null default 0
);
create index clinic_push_jobs_due on public.clinic_push_jobs (next_attempt);

alter table public.clinic_push_devices enable row level security;
alter table public.clinic_push_jobs enable row level security;
revoke all on public.clinic_push_devices, public.clinic_push_jobs from anon, authenticated;
grant select, delete on public.clinic_push_devices, public.clinic_push_jobs to service_role;

create function public.register_clinic_push(p_endpoint text,p_p256dh text,p_auth text,p_availability boolean)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Sign in to enable alerts'; end if;
  if p_endpoint is null or p_endpoint !~ '^https://(fcm\.googleapis\.com|([a-z0-9-]+\.)?push\.apple\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com)/[^[:space:]]+$'
  then raise exception 'This browser notification service is not supported'; end if;
  insert into public.clinic_push_devices(user_id,endpoint,p256dh,auth_key,availability)
  values(auth.uid(),p_endpoint,p_p256dh,p_auth,coalesce(p_availability,false))
  on conflict(endpoint) do update
  set user_id=excluded.user_id,p256dh=excluded.p256dh,auth_key=excluded.auth_key,availability=excluded.availability;
end;
$$;
create function public.remove_clinic_push(p_endpoint text)
returns void language sql security definer set search_path = ''
as $$ delete from public.clinic_push_devices where user_id=auth.uid() and endpoint=p_endpoint; $$;
create function public.clinic_push_device_status(p_endpoint text)
returns boolean language sql stable security definer set search_path = ''
as $$ select availability from public.clinic_push_devices where user_id=auth.uid() and endpoint=p_endpoint; $$;

create function public.enqueue_clinic_push_notice() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.clinic_push_jobs(device_id,user_id,appointment_id,starts_at,for_doctor,kind,expires_at)
  select d.id,d.user_id,new.appointment_id,new.starts_at,new.for_doctor,new.kind,
    case when new.kind='reminder' then new.starts_at else now()+interval '2 hours' end
  from public.clinic_push_devices d where d.user_id=new.recipient_id;
  return new;
end;
$$;
create trigger clinic_notice_push after insert on public.clinic_notices
for each row execute function public.enqueue_clinic_push_notice();

create function public.enqueue_clinic_availability() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.available is true and old.available is distinct from true then
    insert into public.clinic_push_jobs(device_id,user_id,for_doctor,kind,expires_at)
    select d.id,d.user_id,false,'available',now()+interval '10 minutes'
    from public.clinic_push_devices d where d.availability
    and not exists(select 1 from public.clinic_admins a where a.user_id=d.user_id);
  end if;
  return new;
end;
$$;
create trigger clinic_available_push after update of available on public.clinic_status
for each row execute function public.enqueue_clinic_availability();

create function public.generate_clinic_reminders() returns void
language sql security definer set search_path = ''
as $$
  insert into public.clinic_notices (recipient_id,appointment_id,for_doctor,kind,starts_at)
  select a.patient_id,a.id,false,'reminder',a.starts_at from public.clinic_appointments a
  where a.cancelled_at is null and a.starts_at>now()+interval '45 minutes'
    and a.starts_at<=now()+interval '1 hour'
  on conflict (appointment_id,starts_at) where kind='reminder' do nothing;
$$;

create function public.claim_clinic_push_jobs()
returns table(job_id uuid,device_id uuid,endpoint text,p256dh text,auth_key text,kind text,for_doctor boolean)
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.clinic_push_jobs j where j.expires_at<=now() or (j.attempts>=3 and j.next_attempt<=now());
  return query
  with due as (
    select j.id from public.clinic_push_jobs j
    join public.clinic_push_devices d on d.id=j.device_id and d.user_id=j.user_id
    left join public.clinic_appointments a on a.id=j.appointment_id
    where j.next_attempt<=now() and j.expires_at>now() and j.attempts<3
      and (not j.for_doctor or exists(select 1 from public.clinic_admins c where c.user_id=j.user_id))
      and (j.kind<>'reminder' or (a.cancelled_at is null and a.starts_at=j.starts_at))
      and (j.kind<>'available' or (d.availability and exists(select 1 from public.clinic_status s where s.available)))
    order by j.next_attempt,j.id limit 25 for update of j skip locked
  ), leased as (
    update public.clinic_push_jobs j set next_attempt=now()+interval '2 minutes',attempts=j.attempts+1
    from due where due.id=j.id returning j.*
  )
  select l.id,d.id,d.endpoint,d.p256dh,d.auth_key,l.kind,l.for_doctor
  from leased l join public.clinic_push_devices d on d.id=l.device_id;
end;
$$;

revoke all on function public.register_clinic_push(text,text,text,boolean),public.remove_clinic_push(text),
 public.clinic_push_device_status(text), public.enqueue_clinic_push_notice(), public.enqueue_clinic_availability(),
 public.generate_clinic_reminders(), public.claim_clinic_push_jobs() from public,anon,authenticated;
grant execute on function public.register_clinic_push(text,text,text,boolean),public.remove_clinic_push(text),
 public.clinic_push_device_status(text) to authenticated;
grant execute on function public.generate_clinic_reminders(),public.claim_clinic_push_jobs() to service_role;
commit;

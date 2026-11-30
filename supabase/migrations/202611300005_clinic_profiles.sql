begin;

create table public.clinic_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (length(trim(display_name)) between 1 and 100),
  age integer check (age between 0 and 120),
  updated_at timestamptz not null default now()
);
alter table public.clinic_profiles enable row level security;
revoke all on public.clinic_profiles from anon, authenticated;
grant select on public.clinic_profiles to authenticated;
create policy clinic_profiles_self on public.clinic_profiles for select to authenticated
  using (user_id = (select auth.uid()));

create function public.save_clinic_profile(p_display_name text, p_age integer)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Sign in to save your profile'; end if;
  if p_age is null and not public.is_clinic_admin() then raise exception 'Enter your age'; end if;
  insert into public.clinic_profiles as profile (user_id, display_name, age)
  values (auth.uid(), trim(p_display_name), p_age)
  on conflict (user_id) do update
  set display_name = excluded.display_name, age = coalesce(excluded.age, profile.age), updated_at = now();
end;
$$;
revoke all on function public.save_clinic_profile(text,integer) from public, anon, authenticated;
grant execute on function public.save_clinic_profile(text,integer) to authenticated;

drop function public.clinic_patient_directory();
create function public.clinic_patient_directory()
returns table(patient_id uuid, patient_name text, email text, visit_count bigint, age integer, signed_up_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_clinic_admin() then raise exception 'Doctor access required'; end if;
  return query
    with bookings as (
      select distinct on (b.patient_id) b.patient_id, b.patient_name,
        count(*) over (partition by b.patient_id) as visits
      from public.clinic_appointments b
      order by b.patient_id, b.created_at desc, b.id
    )
    select u.id, coalesce(p.display_name, b.patient_name), u.email::text, coalesce(b.visits, 0), p.age, u.created_at
    from auth.users u
    left join public.clinic_profiles p on p.user_id = u.id
    left join bookings b on b.patient_id = u.id
    where p.age is not null or b.patient_id is not null
    order by lower(coalesce(p.display_name, b.patient_name)), u.id;
end;
$$;
revoke all on function public.clinic_patient_directory() from public, anon, authenticated;
grant execute on function public.clinic_patient_directory() to authenticated;

create function public.require_clinic_patient_profile()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.patient_id = auth.uid() and not public.is_clinic_admin() and not exists (
    select 1 from public.clinic_profiles where user_id = new.patient_id and age is not null
  ) then raise exception 'Complete your patient profile before booking'; end if;
  return new;
end;
$$;
revoke all on function public.require_clinic_patient_profile() from public, anon, authenticated;
create trigger clinic_booking_profile before insert on public.clinic_appointments
for each row execute function public.require_clinic_patient_profile();

commit;

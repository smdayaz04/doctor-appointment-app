begin;

-- Keep the existing role table and allow a single authorized doctor.
create unique index clinic_single_doctor on public.clinic_admins ((true));

create table public.clinic_visit_notes (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null references public.clinic_appointments(id) on delete cascade,
  author_id uuid not null default auth.uid() references auth.users(id),
  note text not null check (length(trim(note)) between 1 and 2500),
  created_at timestamptz not null default now()
);
create index clinic_visit_note_appointment on public.clinic_visit_notes(appointment_id,created_at desc);
alter table public.clinic_visit_notes enable row level security;
revoke all on public.clinic_visit_notes from public,anon,authenticated;
grant select,insert (appointment_id,note) on public.clinic_visit_notes to authenticated;
create policy clinic_visit_notes_doctor on public.clinic_visit_notes for all to authenticated
  using ((select public.is_clinic_admin())) with check ((select public.is_clinic_admin()));
create trigger clinic_visit_notes_audit after insert on public.clinic_visit_notes
for each row execute function public.audit_clinic_change();

alter table public.clinic_records add column follow_up_done_at timestamptz;
grant update (follow_up_done_at) on public.clinic_records to authenticated;

alter table public.clinic_notices alter column appointment_id drop not null;
alter table public.clinic_notices add column record_id uuid references public.clinic_records(id) on delete cascade;
alter table public.clinic_notices add constraint clinic_notice_source check ((appointment_id is null) <> (record_id is null));
alter table public.clinic_notices drop constraint clinic_notices_kind_check;
alter table public.clinic_notices add constraint clinic_notices_kind_check check (
  kind in ('booked','rescheduled','cancelled','reminder','confirmed','rejected','change requested','change declined',
    'prescription available','follow-up reminder')
);
create unique index clinic_one_followup_notice on public.clinic_notices(record_id,recipient_id,starts_at)
  where kind = 'follow-up reminder';

create function public.notify_clinic_prescription() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.kind = 'prescription' and new.shared and (tg_op = 'INSERT' or not old.shared) then
    insert into public.clinic_notices(recipient_id,record_id,for_doctor,kind,starts_at)
    select p.account_id,new.id,false,'prescription available',now()
    from public.clinic_patients p where p.id = new.patient_id and p.account_id is not null;
  end if;
  return null;
end;
$$;
revoke all on function public.notify_clinic_prescription() from public,anon,authenticated;
create trigger clinic_prescription_notice after insert or update of shared on public.clinic_records
for each row execute function public.notify_clinic_prescription();

create function public.validate_clinic_record_content() returns trigger
language plpgsql set search_path = '' as $$
declare item jsonb;
begin
  if new.follow_up_done_at is not null and (new.follow_up is null or not new.finalized) then
    raise exception 'A finalized record with a follow-up date is required';
  end if;
  if new.finalized then
    if new.kind = 'consultation' and nullif(trim(new.details->>'complaint'),'') is null then raise exception 'Enter a chief complaint'; end if;
    if new.kind = 'amendment' and nullif(trim(new.details->>'correction'),'') is null then raise exception 'Enter a correction and reason'; end if;
    if new.kind = 'report' and nullif(trim(new.details->>'consent'),'') is null then raise exception 'Record consent or authority'; end if;
    if new.kind = 'tooth' and (coalesce(new.details->>'condition','') not in ('Cavity','Filling','Missing','Extraction','Crown','Root canal','Other')
      or coalesce(new.details->>'stage','') not in ('Proposed','Observed','Completed')) then raise exception 'Enter a tooth condition and status'; end if;
    if new.kind in ('treatment','session') and coalesce(new.details->>'stage','') not in ('Planned','In progress','Completed','Discontinued') then
      raise exception 'Enter a treatment status';
    end if;
    if new.kind = 'treatment' and (nullif(trim(new.details->>'description'),'') is null or
      coalesce(new.details->>'sessions','') !~ '^[1-9][0-9]{0,2}$') then raise exception 'Enter a description and 1 to 999 sessions'; end if;
    if new.kind = 'prescription' then
      if nullif(trim(new.details->>'signoff'),'') is null or nullif(trim(new.details->>'registration'),'') is null
        or nullif(trim(new.details->>'qualifications'),'') is null or jsonb_typeof(new.details->'medicines') is distinct from 'array' then
        raise exception 'Enter medicines and the doctor’s credentials and sign-off';
      end if;
      if jsonb_array_length(new.details->'medicines') not between 1 and 12 then raise exception 'Enter between 1 and 12 medicines'; end if;
      for item in select value from jsonb_array_elements(new.details->'medicines') loop
        if coalesce(length(trim(item->>'medicine')),0) not between 1 and 150 or coalesce(length(trim(item->>'dosage')),0) not between 1 and 150
          or coalesce(length(trim(item->>'frequency')),0) not between 1 and 150 or coalesce(length(trim(item->>'duration')),0) not between 1 and 150 then
          raise exception 'Enter a medicine, dosage, frequency and duration for each item';
        end if;
      end loop;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.validate_clinic_record_content() from public,anon,authenticated;
create trigger clinic_record_content before insert or update on public.clinic_records
for each row execute function public.validate_clinic_record_content();

create or replace function public.generate_clinic_reminders() returns void
language sql security definer set search_path = '' as $$
  insert into public.clinic_notices (recipient_id,appointment_id,for_doctor,kind,starts_at)
  select a.patient_id,a.id,false,'reminder',a.starts_at from public.clinic_appointments a
  where a.visit_status = 'confirmed' and a.patient_id is not null and a.starts_at > now()+interval '45 minutes'
    and a.starts_at <= now()+interval '1 hour'
  on conflict (appointment_id,starts_at) where kind='reminder' do nothing;

  insert into public.clinic_notices(recipient_id,record_id,for_doctor,kind,starts_at)
  select p.account_id,r.id,false,'follow-up reminder',r.follow_up::timestamp at time zone 'Asia/Kolkata'
  from public.clinic_records r join public.clinic_patients p on p.id = r.patient_id
  where p.account_id is not null and r.finalized and r.shared and r.follow_up_done_at is null
    and r.follow_up = (now() at time zone 'Asia/Kolkata')::date
    and r.kind in ('consultation','treatment','session','prescription')
  on conflict (record_id,recipient_id,starts_at) where kind='follow-up reminder' do nothing;
$$;

create function public.clinic_followup_stats(p_start date,p_end date) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_clinic_admin() then raise exception 'Doctor access required'; end if;
  return jsonb_build_object(
    'completion', (select coalesce(round(100.0 * count(follow_up_done_at) / nullif(count(*),0),1),0)
      from public.clinic_records where finalized and follow_up between p_start and least(p_end,(now() at time zone 'Asia/Kolkata')::date)
        and kind in ('consultation','treatment','session','prescription')),
    'due', coalesce((select jsonb_agg(x) from (
      select r.id,r.patient_id,p.name as patient,r.title from public.clinic_records r join public.clinic_patients p on p.id = r.patient_id
      where r.finalized and r.follow_up_done_at is null and r.follow_up = (now() at time zone 'Asia/Kolkata')::date
        and r.kind in ('consultation','treatment','session','prescription') order by p.name,r.id limit 100
    ) x),'[]'::jsonb)
  );
end;
$$;
revoke all on function public.clinic_followup_stats(date,date) from public,anon,authenticated;
grant execute on function public.clinic_followup_stats(date,date) to authenticated;

commit;

begin;

create table public.clinic_corrections (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.clinic_patients(id),
  requester uuid not null default auth.uid() references auth.users(id),
  request text not null check (length(trim(request)) between 1 and 2500),
  response text check (length(trim(response)) between 1 and 2500),
  created_at timestamptz not null default now()
);
create index clinic_corrections_patient on public.clinic_corrections(patient_id,created_at desc);
alter table public.clinic_corrections enable row level security;
revoke all on public.clinic_corrections from public,anon,authenticated;
grant select, insert (patient_id,request), update (response) on public.clinic_corrections to authenticated;
create policy clinic_corrections_read on public.clinic_corrections for select to authenticated using (
  (select public.is_clinic_admin()) or (requester = (select auth.uid()) and exists (
    select 1 from public.clinic_patients p where p.id = patient_id and p.account_id = (select auth.uid())
  )));
create policy clinic_corrections_create on public.clinic_corrections for insert to authenticated with check (
  requester = (select auth.uid()) and exists (
    select 1 from public.clinic_patients p where p.id = patient_id and p.account_id = (select auth.uid())
  ));
create policy clinic_corrections_resolve on public.clinic_corrections for update to authenticated
  using ((select public.is_clinic_admin())) with check ((select public.is_clinic_admin()));
create trigger clinic_correction_audit after insert or update on public.clinic_corrections
for each row execute function public.audit_clinic_change();

create function public.link_clinic_visit(p_visit uuid,p_chart uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_clinic_admin() then raise exception 'Doctor access required'; end if;
  update public.clinic_appointments set chart_id = p_chart where id = p_visit and patient_id is not null;
  if not found then raise exception 'This appointment cannot be linked or reassigned'; end if;
end;
$$;
revoke all on function public.link_clinic_visit(uuid,uuid) from public,anon,authenticated;
grant execute on function public.link_clinic_visit(uuid,uuid) to authenticated;

create function public.book_clinic_linked_patient(p_chart uuid,p_starts_at timestamptz,p_reason text,
  p_patient_age integer,p_patient_gender text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare chart_name text; appointment uuid;
begin
  select name into chart_name from public.clinic_patients where id = p_chart and account_id = auth.uid() for share;
  if not found then raise exception 'This patient chart is unavailable'; end if;
  appointment := public.save_clinic_appointment_with_details(p_starts_at,null,chart_name,p_reason,p_patient_age,p_patient_gender);
  update public.clinic_appointments set chart_id = p_chart where id = appointment;
  return appointment;
end;
$$;
revoke all on function public.book_clinic_linked_patient(uuid,timestamptz,text,integer,text) from public,anon,authenticated;
grant execute on function public.book_clinic_linked_patient(uuid,timestamptz,text,integer,text) to authenticated;

create function public.clinic_public_hours()
returns table(weekday integer,opens time,closes time,break_start time,break_end time)
language sql stable security definer set search_path = '' as $$
  select h.weekday,h.opens,h.closes,h.break_start,h.break_end from public.clinic_hours h order by h.weekday;
$$;
revoke all on function public.clinic_public_hours() from public,anon,authenticated;
grant execute on function public.clinic_public_hours() to anon,authenticated;

alter table public.clinic_records add column progress_status text
  check (progress_status is null or (kind = 'treatment' and
    progress_status in ('Planned','In progress','Completed','Discontinued')));

create function public.update_clinic_treatment(p_plan uuid,p_stage text,p_notes text) returns void
language plpgsql security definer set search_path = '' as $$
declare plan public.clinic_records;
begin
  if not public.is_clinic_admin() then raise exception 'Doctor access required'; end if;
  if p_stage is null or p_stage not in ('Planned','In progress','Completed','Discontinued')
    or coalesce(length(trim(p_notes)),0) not between 1 and 2000 then
    raise exception 'Enter a valid status and progress note';
  end if;
  select * into strict plan from public.clinic_records where id = p_plan and kind = 'treatment' and finalized for update;
  update public.clinic_records set progress_status = p_stage where id = p_plan;
  insert into public.clinic_records(patient_id,kind,title,details,parent_id,event_date,finalized)
    values (plan.patient_id,'session','Treatment progress update',
      jsonb_build_object('stage',p_stage,'notes',trim(p_notes)),p_plan,(now() at time zone 'Asia/Kolkata')::date,true);
end;
$$;
revoke all on function public.update_clinic_treatment(uuid,text,text) from public,anon,authenticated;
grant execute on function public.update_clinic_treatment(uuid,text,text) to authenticated;

commit;

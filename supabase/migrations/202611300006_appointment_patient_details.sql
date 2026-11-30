
begin;
alter table public.clinic_appointments
  add column patient_age integer check (patient_age between 0 and 120),
  add column patient_gender text check (patient_gender in ('Female', 'Male', 'Non-binary', 'Other', 'Prefer not to say'));

create function public.save_clinic_appointment_with_details(
  p_starts_at timestamptz, p_appointment_id uuid default null,
  p_patient_name text default null, p_reason text default null,
  p_patient_age integer default null, p_patient_gender text default null
) returns uuid language plpgsql security definer set search_path = ''
as $$
declare appointment uuid;
begin
  if p_appointment_id is null and (p_patient_age is null or p_patient_gender is null) then
    raise exception 'Enter the patient age and select a gender option.';
  end if;
  appointment := public.save_clinic_appointment(p_starts_at, p_appointment_id, p_patient_name, p_reason);
  if p_appointment_id is null then
    update public.clinic_appointments set patient_age = p_patient_age, patient_gender = p_patient_gender
    where id = appointment;
  end if;
  return appointment;
end;
$$;

create function public.book_for_clinic_patient_with_details(
  p_email text, p_starts_at timestamptz, p_patient_name text, p_reason text,
  p_patient_age integer, p_patient_gender text
) returns uuid language plpgsql security definer set search_path = ''
as $$
declare appointment uuid;
begin
  if p_patient_age is null or p_patient_gender is null then
    raise exception 'Enter the patient age and select a gender option.';
  end if;
  appointment := public.book_for_clinic_patient(p_email, p_starts_at, p_patient_name, p_reason);
  update public.clinic_appointments set patient_age = p_patient_age, patient_gender = p_patient_gender
  where id = appointment;
  return appointment;
end;
$$;

revoke all on function public.save_clinic_appointment_with_details(timestamptz,uuid,text,text,integer,text),
  public.book_for_clinic_patient_with_details(text,timestamptz,text,text,integer,text) from public, anon, authenticated;
grant execute on function public.save_clinic_appointment_with_details(timestamptz,uuid,text,text,integer,text),
  public.book_for_clinic_patient_with_details(text,timestamptz,text,text,integer,text) to authenticated;
commit;

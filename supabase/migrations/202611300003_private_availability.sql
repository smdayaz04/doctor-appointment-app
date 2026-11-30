begin;

-- The public website has no appointment or live doctor availability data.
drop policy clinic_status_read on public.clinic_status;
revoke select on public.clinic_status from anon;
create policy clinic_status_patient_read on public.clinic_status
  for select to authenticated using (true);

revoke execute on function public.clinic_slots(date) from anon;
grant execute on function public.clinic_slots(date) to authenticated;

commit;

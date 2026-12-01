-- Run on a disposable Supabase database after applying the migrations.
-- The test replaces the doctor role and all its generated data inside a rolled back transaction.
begin;

insert into auth.users (id,email,email_confirmed_at) values
  ('10000000-0000-4000-8000-000000000001','clinic-test-doctor@example.invalid',now()),
  ('10000000-0000-4000-8000-000000000002','clinic-test-patient@example.invalid',now()),
  ('10000000-0000-4000-8000-000000000003','clinic-test-other@example.invalid',now());
delete from public.clinic_admins;
insert into public.clinic_admins values ('10000000-0000-4000-8000-000000000001');

set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',true);
select public.save_clinic_profile('Synthetic patient',25);

do $$
declare
  p_day date := (now() at time zone 'Asia/Kolkata')::date + 7;
  first_slot timestamptz;
  second_slot timestamptz;
  appointment uuid;
  original timestamptz;
begin
  while extract(isodow from p_day) <> 1 loop p_day := p_day + 1; end loop;
  select min(starts_at),max(starts_at) into first_slot,second_slot from public.clinic_slots(p_day);
  if first_slot is null or first_slot = second_slot then raise exception 'Expected two distinct clinic slots'; end if;
  appointment := public.save_clinic_appointment_with_details(first_slot,null,'Synthetic patient','Test visit',25,'Prefer not to say');
  if not exists (select 1 from public.clinic_appointments where id = appointment and visit_status = 'pending') then
    raise exception 'New patient booking did not await confirmation';
  end if;
  begin
    perform public.save_clinic_appointment_with_details(first_slot,null,'Test duplicate','Test visit',25,'Prefer not to say');
    raise exception 'Double booking was allowed' using errcode = 'XX000';
  exception when raise_exception or exclusion_violation then null;
  end;
  perform public.save_clinic_appointment_with_details(second_slot,appointment);
  select starts_at into original from public.clinic_appointments where id = appointment and requested_start = second_slot;
  if original is distinct from first_slot then raise exception 'Reschedule request displaced the original booking'; end if;
  begin
    perform public.manage_clinic_visit(appointment,'approve change');
    raise exception 'Patient could approve a reschedule' using errcode = 'XX000';
  exception when raise_exception then null;
  end;
  begin
    perform public.clinic_dashboard_details();
    raise exception 'Patient could load the doctor dashboard feed' using errcode = 'XX000';
  exception when raise_exception then null;
  end;
  perform set_config('clinic.test_appointment',appointment::text,true);
  perform set_config('clinic.test_original',first_slot::text,true);
  perform set_config('clinic.test_reschedule',second_slot::text,true);
end;
$$;

select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
do $$
declare
  appointment uuid := current_setting('clinic.test_appointment')::uuid;
  patient uuid := '20000000-0000-4000-8000-000000000001';
  record uuid := '30000000-0000-4000-8000-000000000001';
  invoice uuid;
  supply uuid;
  plan uuid;
  followup uuid;
  followup_slot timestamptz;
  clinic_date date := (current_setting('clinic.test_original')::timestamptz at time zone 'Asia/Kolkata')::date;
  report_path text := patient::text || '/40000000-0000-4000-8000-000000000001.pdf';
begin
  perform public.manage_clinic_visit(appointment,'confirmed');
  perform public.manage_clinic_visit(appointment,'approve change');
  if not exists (select 1 from public.clinic_appointments where id = appointment
    and starts_at = current_setting('clinic.test_reschedule')::timestamptz and requested_start is null
    and visit_status = 'confirmed') then raise exception 'Doctor reschedule was not saved'; end if;
  perform public.manage_clinic_visit(appointment,'arrived');
  perform public.manage_clinic_visit(appointment,'waiting');
  if not (public.clinic_dashboard_details()->'arrivals' ? appointment::text) then
    raise exception 'Dashboard did not include the recorded arrival time';
  end if;
  perform public.manage_clinic_visit(appointment,'in consultation');
  perform public.manage_clinic_visit(appointment,'completed');
  update public.clinic_hours set duration = 15 where weekday = extract(isodow from clinic_date);
  if exists (select 1 from public.clinic_slots(clinic_date)
    where starts_at = current_setting('clinic.test_reschedule')::timestamptz + interval '15 minutes') then
    raise exception 'A shorter slot overlapped an existing 30-minute reservation';
  end if;
  update public.clinic_hours set duration = 30 where weekday = extract(isodow from clinic_date);
  insert into public.clinic_closures(day,reason) values (clinic_date,'Synthetic closure');
  if exists (select 1 from public.clinic_slots(clinic_date)) then raise exception 'A closure allowed online booking'; end if;
  delete from public.clinic_closures where day = clinic_date;

  insert into public.clinic_patients(id,name,account_id,authorization_note)
    values (patient,'Synthetic patient','10000000-0000-4000-8000-000000000002','Synthetic identity check');
  select min(starts_at) into followup_slot from public.clinic_slots(clinic_date)
    where starts_at <> current_setting('clinic.test_original')::timestamptz;
  followup := public.book_clinic_followup(patient,followup_slot,'Synthetic future follow-up');
  if not exists (select 1 from public.clinic_appointments where id = followup and chart_id = patient
    and visit_status = 'confirmed' and starts_at = followup_slot) then
    raise exception 'Follow-up booking did not use the selected chart and slot';
  end if;
  insert into public.clinic_records(patient_id,kind,title,details,event_date,finalized,shared)
    values (patient,'consultation','Test consultation','{"complaint":"Synthetic complaint"}',current_date,true,true)
    returning id into record;
  begin
    update public.clinic_records set title = 'Untracked edit' where id = record;
    raise exception 'Finalized consultation could be edited' using errcode = 'XX000';
  exception when raise_exception then null;
  end;
  insert into public.clinic_records(patient_id,kind,title,details,event_date,finalized,shared)
    values (patient,'report','Synthetic report',jsonb_build_object('path',report_path,'consent','Synthetic consent'),current_date,true,true);
  insert into public.clinic_records(patient_id,kind,title,details,event_date,finalized)
    values (patient,'tooth','Test tooth', '{"tooth":11,"condition":"Cavity","stage":"Observed"}',current_date,true);
  if (select count(*) from public.read_clinic_tooth_history(patient,11)) <> 1 then raise exception 'Tooth history failed'; end if;
  insert into public.clinic_records(patient_id,kind,title,details,event_date,finalized)
    values (patient,'treatment','Synthetic plan','{"description":"Synthetic plan","sessions":2,"stage":"Planned"}',current_date,true)
    returning id into plan;
  perform public.update_clinic_treatment(plan,'In progress','Synthetic progress');
  if not exists (select 1 from public.read_clinic_records(patient) where id = plan and progress_status = 'In progress')
    or not exists (select 1 from public.read_clinic_records(patient) where parent_id = plan and kind = 'session') then
    raise exception 'Treatment progress or its history was not saved';
  end if;

  invoice := public.issue_clinic_invoice(patient,'[{"label":"Consultation","amount":50000}]',5000,'Synthetic discount');
  perform public.record_clinic_payment(invoice,15000,'Cash');
  begin
    perform public.record_clinic_payment(invoice,30001,'UPI');
    raise exception 'Invoice overpayment accepted' using errcode = 'XX000';
  exception when raise_exception then null;
  end;
  update public.clinic_invoices set shared = true where id = invoice;
  perform set_config('clinic.test_invoice',invoice::text,true);

  insert into public.clinic_records(patient_id,kind,title,details,event_date,finalized,shared)
    values (patient,'prescription','Synthetic signed prescription',
      '{"signoff":"Synthetic doctor","registration":"TEST ONLY","qualifications":"TEST ONLY","medicines":[{"medicine":"Synthetic placeholder","dosage":"TEST ONLY","frequency":"TEST ONLY","duration":"TEST ONLY"}]}',
      current_date,true,true);
  if not public.can_read_clinic_report(report_path) then raise exception 'Doctor cannot access their own report'; end if;
  perform public.link_clinic_visit(appointment,patient);

  insert into public.clinic_inventory(name,minimum) values ('Synthetic supply',1) returning id into supply;
  perform public.adjust_clinic_stock(supply,5,'Synthetic purchase');
  perform public.adjust_clinic_stock(supply,-2,'Synthetic use');
  if not exists (select 1 from public.clinic_inventory where id = supply and quantity = 3) then raise exception 'Inventory quantity incorrect'; end if;
  if (public.clinic_period_report(current_date - 1,current_date + 20)->>'outstanding')::numeric < 30000 then
    raise exception 'Report did not include invoice balance';
  end if;
  if (public.clinic_dashboard_details()->>'outstanding')::numeric < 30000 or
    (public.clinic_dashboard_details()->>'unpaid')::integer < 1 then
    raise exception 'Dashboard did not include the unpaid invoice';
  end if;
end;
$$;

select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000003',true);
do $$
declare patient uuid := '20000000-0000-4000-8000-000000000001';
begin
  if exists (select 1 from public.clinic_patients where id = patient)
    or exists (select 1 from public.clinic_appointments where id = current_setting('clinic.test_appointment')::uuid)
    or exists (select 1 from public.clinic_invoices where id = current_setting('clinic.test_invoice')::uuid)
    or public.can_read_clinic_report(patient::text || '/40000000-0000-4000-8000-000000000001.pdf')
    then raise exception 'Another patient can read private records';
  end if;
  begin
    perform public.read_clinic_records(patient);
    raise exception 'Another patient could load clinical history' using errcode = 'XX000';
  exception when raise_exception then null;
  end;
end;
$$;

select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',true);
do $$
declare patient uuid := '20000000-0000-4000-8000-000000000001';
begin
  if (select count(*) from public.read_clinic_records(patient)) <> 3
    or not public.can_read_clinic_report(patient::text || '/40000000-0000-4000-8000-000000000001.pdf')
    or not exists (select 1 from public.clinic_payments where invoice_id = current_setting('clinic.test_invoice')::uuid and amount = 15000)
    then raise exception 'Own account could not read the intended releases';
  end if;
  if not exists (select 1 from public.clinic_notices where kind = 'prescription available') then
    raise exception 'Released prescription did not notify the patient';
  end if;
  insert into public.clinic_feedback(appointment_id,rating,comments)
    values (current_setting('clinic.test_appointment')::uuid,5,'Synthetic feedback');
  insert into public.clinic_corrections(patient_id,request) values (patient,'Synthetic correction request');
  perform public.book_clinic_linked_patient(patient,current_setting('clinic.test_original')::timestamptz,'Test dependent visit',10,'Prefer not to say');
  if not exists (select 1 from public.clinic_appointments where chart_id = patient and visit_status = 'pending') then
    raise exception 'Linked patient booking failed';
  end if;
end;
$$;

select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
update public.clinic_patients set account_id = '10000000-0000-4000-8000-000000000003',
  authorization_note = 'Synthetic access change' where id = '20000000-0000-4000-8000-000000000001';

select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000003',true);
do $$
declare patient uuid := '20000000-0000-4000-8000-000000000001';
begin
  if exists (select 1 from public.read_clinic_records(patient))
    or exists (select 1 from public.clinic_invoices where id = current_setting('clinic.test_invoice')::uuid)
    or public.can_read_clinic_report(patient::text || '/40000000-0000-4000-8000-000000000001.pdf')
    or exists (select 1 from public.clinic_corrections where patient_id = patient)
    then raise exception 'Reassigning the chart carried forward prior releases';
  end if;
end;
$$;
rollback;

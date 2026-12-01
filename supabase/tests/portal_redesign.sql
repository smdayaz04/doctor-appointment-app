begin;

insert into auth.users (id,email,email_confirmed_at) values
 ('61000000-0000-4000-8000-000000000001','primary@example.invalid',now()),
 ('61000000-0000-4000-8000-000000000002','newdoctor@example.invalid',now()),
 ('61000000-0000-4000-8000-000000000003','portalpatient@example.invalid',now());
insert into auth.identities(user_id,provider,provider_id,identity_data)
values ('61000000-0000-4000-8000-000000000002','google','synthetic-test-doctor',
  '{"sub":"synthetic-test-doctor","email":"newdoctor@example.invalid"}');
delete from public.clinic_admins;
insert into public.clinic_admins(user_id,is_primary) values ('61000000-0000-4000-8000-000000000001',true);

set local role authenticated;
select set_config('request.jwt.claim.sub','61000000-0000-4000-8000-000000000003',true);
do $$
begin
  if public.clinic_patient_overview()->>'prescriptions' <> '0' then raise exception 'Empty patient summary should contain zero'; end if;
  begin
    perform public.activate_clinic_doctor('newdoctor@example.invalid',true);
    raise exception 'Patient could grant doctor access' using errcode = 'XX000';
  exception when raise_exception then null;
  end;
end;
$$;

select set_config('request.jwt.claim.sub','61000000-0000-4000-8000-000000000001',true);
do $$
begin
  if public.clinic_doctor_account_status() <> 'primary' then raise exception 'Expected existing primary doctor'; end if;
  perform public.activate_clinic_doctor(' NEWDOCTOR@example.invalid ',true);
  if not public.is_clinic_admin() or public.clinic_doctor_account_status() <> 'doctor' then raise exception 'Existing account lost access'; end if;
end;
$$;

select set_config('request.jwt.claim.sub','61000000-0000-4000-8000-000000000002',true);
do $$
declare chart uuid; invoice uuid; plan uuid;
begin
  if not public.is_clinic_admin() or public.clinic_doctor_account_status() <> 'primary' then raise exception 'Primary assignment failed'; end if;
  if not exists (select 1 from public.clinic_audit where action = 'designate primary doctor'
    and actor_id = '61000000-0000-4000-8000-000000000001' and record_id = '61000000-0000-4000-8000-000000000002') then
    raise exception 'Activation was not audited';
  end if;
  chart := gen_random_uuid();
  insert into public.clinic_patients(id,name,account_id,authorization_note)
  values (chart,'Synthetic patient','61000000-0000-4000-8000-000000000003','Synthetic verification');
  invoice := public.issue_clinic_invoice(chart,'[{"label":"Synthetic item","amount":12000}]',2000,'Synthetic discount');
  update public.clinic_invoices set shared = true where id = invoice;
  perform public.record_clinic_payment(invoice,3500,'Cash');
  insert into public.clinic_records(patient_id,kind,title,details,event_date,finalized)
    values(chart,'treatment','Synthetic plan','{"stage":"Planned","description":"Synthetic plan","sessions":2}',current_date,true)
    returning id into plan;
  insert into public.clinic_records(patient_id,kind,title,details,parent_id,event_date,finalized)
    values(chart,'session','Synthetic completed session','{"stage":"Completed"}',plan,current_date,true);
  if public.clinic_treatment_progress(plan)->>'completed' <> '1' or not exists (
    select 1 from public.read_clinic_records(chart) where id = plan and finalized_by = auth.uid() and finalized_at is not null
  ) then raise exception 'Treatment progress or clinical attribution is wrong'; end if;
  if (select count(*) from public.read_clinic_records(chart,0,'session')) <> 1
    or exists (select 1 from public.read_clinic_records(chart,0,'prescription')) then
    raise exception 'Clinical record filtering returned the wrong types';
  end if;
  if coalesce((select sum(collections) from public.clinic_collection_trend(current_date-1,current_date+1)),0) < 3500 then
    raise exception 'Collections trend omitted the recorded payment';
  end if;
end;
$$;

select set_config('request.jwt.claim.sub','61000000-0000-4000-8000-000000000003',true);
do $$
begin
  if public.clinic_patient_overview()->>'outstanding' is distinct from '6500' then raise exception 'Patient balance did not reflect partial payment'; end if;
  if not exists (select 1 from public.clinic_notices where kind = 'payment recorded') then raise exception 'Patient payment notification missing'; end if;
end;
$$;

rollback;

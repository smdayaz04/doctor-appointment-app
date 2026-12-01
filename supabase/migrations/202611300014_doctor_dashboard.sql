begin;

alter table public.clinic_appointments add column arrived_at timestamptz;

create function public.capture_clinic_arrival() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.arrived_at is null and new.visit_status in ('arrived','waiting') then
    if tg_op = 'INSERT' or old.visit_status not in ('arrived','waiting') then new.arrived_at := now(); end if;
  end if;
  return new;
end;
$$;
revoke all on function public.capture_clinic_arrival() from public,anon,authenticated;
create trigger clinic_capture_arrival before insert or update of visit_status on public.clinic_appointments
for each row execute function public.capture_clinic_arrival();

-- A read-only dashboard projection over existing clinical and billing records.
create function public.clinic_dashboard_details()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if not public.is_clinic_admin() then raise exception 'Doctor access required'; end if;
  return (
    with followups as (
      select r.id, r.patient_id, p.name, r.title, r.follow_up as day, r.follow_up_done_at as done_at
      from public.clinic_records r join public.clinic_patients p on p.id = r.patient_id
      where r.finalized and (r.follow_up <= today + 14 or r.follow_up_done_at is not null)
        and r.kind in ('consultation','treatment','session','prescription')
    ), balances as (
      select i.id, i.patient_id, p.name, i.created_at,
        i.subtotal - i.discount - coalesce(sum(pay.amount),0) as due
      from public.clinic_invoices i join public.clinic_patients p on p.id = i.patient_id
      left join public.clinic_payments pay on pay.invoice_id = i.id
      group by i.id,p.name
      having i.subtotal - i.discount - coalesce(sum(pay.amount),0) > 0
    ), activity as (
      (select p.id, p.id as chart_id, p.name, 'Patient chart created'::text as label, p.created_at as happened
       from public.clinic_patients p order by p.created_at desc,p.id limit 8)
      union all
      (select p.user_id,null::uuid,p.display_name,'Portal account registered',u.created_at
       from public.clinic_profiles p join auth.users u on u.id = p.user_id where p.age is not null
       order by u.created_at desc,p.user_id limit 8)
      union all
      (select a.id,a.chart_id,a.patient_name,'Visit completed',a.starts_at
       from public.clinic_appointments a where a.visit_status = 'completed'
       order by a.starts_at desc,a.id limit 8)
      union all
      (select r.id,r.patient_id,p.name,case when r.kind = 'prescription' then 'Prescription created' else 'Treatment updated' end,r.created_at
       from public.clinic_records r join public.clinic_patients p on p.id = r.patient_id
       where r.finalized and r.kind in ('prescription','treatment','session')
       order by r.created_at desc,r.id limit 8)
      union all
      (select pay.id,i.patient_id,p.name,'Payment recorded',pay.created_at
       from public.clinic_payments pay join public.clinic_invoices i on i.id = pay.invoice_id
       join public.clinic_patients p on p.id = i.patient_id order by pay.created_at desc,pay.id limit 8)
    )
    select jsonb_build_object(
      'due_today', (select count(*) from followups where day = today and done_at is null),
      'unpaid', (select count(*) from balances),
      'outstanding', (select coalesce(sum(due),0) from balances),
      'revenue', (select coalesce(sum(amount),0) from public.clinic_payments
        where created_at >= (date_trunc('month',today::timestamp) at time zone 'Asia/Kolkata')
          and created_at < ((today + 1)::timestamp at time zone 'Asia/Kolkata')),
      'arrivals', (select coalesce(jsonb_object_agg(id,arrived_at),'{}'::jsonb)
        from public.clinic_appointments where visit_status in ('arrived','waiting') and arrived_at is not null),
      'followups', coalesce((select jsonb_agg(f order by f.day,f.name,f.id) from followups f),'[]'::jsonb),
      'balances', coalesce((select jsonb_agg(b order by b.created_at desc,b.id) from balances b),'[]'::jsonb),
      'activity', coalesce((select jsonb_agg(a order by a.happened desc,a.id)
        from (select * from activity order by happened desc,id limit 8) a),'[]'::jsonb)
    )
  );
end;
$$;
revoke all on function public.clinic_dashboard_details() from public,anon,authenticated;
grant execute on function public.clinic_dashboard_details() to authenticated;

-- Use the same slot and overlap triggers as other appointment creation paths.
create function public.book_clinic_followup(p_chart uuid,p_time timestamptz,p_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare result uuid;
begin
  if not public.is_clinic_admin() then raise exception 'Doctor access required'; end if;
  insert into public.clinic_appointments(chart_id,patient_id,starts_at,patient_name,reason,visit_status)
  select p.id,p.account_id,p_time,p.name,trim(p_reason),'confirmed'
  from public.clinic_patients p where p.id = p_chart returning id into result;
  if not found then raise exception 'Patient chart unavailable'; end if;
  return result;
end;
$$;
revoke all on function public.book_clinic_followup(uuid,timestamptz,text) from public,anon,authenticated;
grant execute on function public.book_clinic_followup(uuid,timestamptz,text) to authenticated;
commit;

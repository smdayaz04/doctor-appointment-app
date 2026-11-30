begin;

-- Webhooks on this table expose only an event ID and timestamp.
create table public.clinic_booking_alerts (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now()
);
alter table public.clinic_booking_alerts enable row level security;
revoke all on public.clinic_booking_alerts from anon, authenticated;

create function public.enqueue_clinic_booking_alert() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.clinic_booking_alerts default values;
  return new;
end;
$$;
revoke all on function public.enqueue_clinic_booking_alert() from public, anon, authenticated;

create trigger clinic_booking_alert after insert on public.clinic_appointments
for each row execute function public.enqueue_clinic_booking_alert();

commit;

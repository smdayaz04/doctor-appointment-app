begin;

alter table public.clinic_admins
  add column is_primary boolean not null default false;

-- The sole existing doctor remains primary on upgrade.
update public.clinic_admins set is_primary = true;
create unique index clinic_one_primary_doctor on public.clinic_admins ((true)) where is_primary;
drop index public.clinic_single_doctor;

commit;

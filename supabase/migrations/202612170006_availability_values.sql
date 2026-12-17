alter table public.profiles drop constraint profiles_availability_check;
update public.profiles set availability='busy' where availability='dnd';
alter table public.profiles add constraint profiles_availability_check
  check (availability in ('available','busy','offline'));

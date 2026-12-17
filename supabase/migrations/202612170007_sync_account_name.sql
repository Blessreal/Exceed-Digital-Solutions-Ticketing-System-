create function public.sync_account_name() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  display_name text := regexp_replace(new.raw_user_meta_data->>'full_name', '^[[:space:]]+|[[:space:]]+$', '', 'g');
begin
  if jsonb_typeof(new.raw_user_meta_data->'full_name') = 'string'
     and char_length(display_name) between 1 and 120 then
    update public.profiles set full_name = display_name
      where id = new.id and full_name is distinct from display_name;
  end if;
  return new;
end;
$$;

revoke execute on function public.sync_account_name() from public, anon, authenticated;

create trigger sync_account_name
after update of raw_user_meta_data on auth.users
for each row execute function public.sync_account_name();

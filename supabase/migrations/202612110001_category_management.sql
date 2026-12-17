create function public.manage_category(p_id uuid, p_name text, p_active boolean)
returns void language plpgsql security definer set search_path='' as $$
declare
  actor public.profiles;
  category_name text := trim(p_name);
begin
  actor := public.require_actor(array['admin']);
  if category_name is null or char_length(category_name) not between 1 and 120 or p_active is null then
    raise exception 'Enter a category name and status' using errcode='22023';
  end if;

  if p_id is null then
    insert into public.ticket_categories(name, active) values(category_name, p_active);
  else
    update public.ticket_categories set name=category_name, active=p_active where id=p_id;
    if not found then
      raise exception 'Category unavailable';
    end if;
  end if;

  perform public.log_event(actor, null, 'Category saved',
    category_name || case when p_active then ' (active)' else ' (inactive)' end);
exception when unique_violation then
  raise exception 'This category name is already in use' using errcode='23505';
end $$;

revoke execute on function public.manage_category(uuid,text,boolean) from public, anon, authenticated;
grant execute on function public.manage_category(uuid,text,boolean) to authenticated;

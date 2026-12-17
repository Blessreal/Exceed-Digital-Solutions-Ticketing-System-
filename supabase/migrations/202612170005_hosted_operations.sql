create function public.workspace_space_comments(target uuid) returns table(id uuid, body text, actor_name text)
language sql stable security definer set search_path = '' as $$
  select c.id,c.body,c.actor_name from public.ticket_comments c
  join public.tickets t on t.id=c.ticket_id join public.spaces s on s.id=t.space_id
  where t.id=target and t.kind='group' and t.archived_at is null and s.archived_at is null
    and not c.internal and public.can_read_space(s.id) order by c.created_at,c.id
$$;

create function public.workspace_space_mutation(command text, args jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  actor public.profiles := public.require_actor(array['admin']);
  target uuid := nullif(args->>'id','')::uuid;
  scope uuid := coalesce(nullif(args->>'spaceId','')::uuid,target);
  folder uuid := nullif(args->>'folderId','')::uuid;
  item_kind text := args->>'kind';
  label text := btrim(args->>'name');
  source public.spaces;
  result uuid;
  old_folder public.space_folders;
  new_folder uuid;
begin
  select * into strict source from public.spaces where id=scope for update;
  case command
    when 'archive' then
      update public.spaces set archived_at=now(), archived_by=actor.id where id=scope and archived_at is null;
    when 'restore' then
      update public.spaces set archived_at=null, archived_by=null, archive_reason=null where id=scope;
    when 'delete' then
      if exists(select 1 from public.tickets where space_id=scope) then raise exception 'Move all linked tickets before deleting this Space'; end if;
      delete from public.space_lists where space_id=scope;
      delete from public.space_folders where space_id=scope;
      delete from public.space_members where space_id=scope;
      delete from public.spaces where id=scope;
    when 'duplicate' then
      insert into public.spaces(name,description,icon,color,is_private,permission,created_by)
        values(left(source.name,44)||' copy '||left(gen_random_uuid()::text,8),source.description,source.icon,source.color,
          source.is_private,source.permission,actor.id) returning id into result;
      insert into public.space_members(space_id,profile_id,added_by)
        select result,profile_id,actor.id from public.space_members where space_id=scope;
      insert into public.space_lists(space_id,name) select result,name from public.space_lists where space_id=scope and folder_id is null;
      for old_folder in select * from public.space_folders where space_id=scope loop
        insert into public.space_folders(space_id,name) values(result,old_folder.name) returning id into new_folder;
        insert into public.space_lists(space_id,folder_id,name)
          select result,new_folder,name from public.space_lists where space_id=scope and folder_id=old_folder.id;
      end loop;
    when 'save_item' then
      if source.archived_at is not null or item_kind not in ('folder','list')
        or coalesce(char_length(label),0) not between 1 and 60 or lower(label)='unassigned'
      then raise exception 'Enter a valid name and select an active Space'; end if;
      if item_kind='folder' then
        if target is null then insert into public.space_folders(space_id,name) values(scope,label) returning id into result;
        else update public.space_folders set name=label where space_id=scope and id=target returning id into strict result; end if;
      else
        if target is null then insert into public.space_lists(space_id,folder_id,name) values(scope,folder,label) returning id into result;
        else update public.space_lists set name=label where space_id=scope and id=target returning id into strict result; end if;
      end if;
    when 'delete_item' then
      if item_kind='folder' then
        update public.space_lists l set folder_id=null,name=case when exists (
          select 1 from public.space_lists root where root.space_id=scope and root.folder_id is null and lower(root.name)=lower(l.name)
        ) then left(l.name,48)||' '||left(l.id::text,8) else l.name end where l.space_id=scope and l.folder_id=target;
        delete from public.space_folders where space_id=scope and id=target;
      elsif item_kind='list' then
        update public.tickets set space_list_id=null where space_id=scope and space_list_id=target;
        delete from public.space_lists where space_id=scope and id=target;
      else raise exception 'Invalid Space item'; end if;
    else raise exception 'Unsupported Space operation';
  end case;
  perform public.log_event(actor,null,'Space updated',source.name,true);
  return result;
end $$;

-- File bytes are deleted through the Storage API after the relational transaction commits.
create table public.workspace_storage_cleanup (
  object_path text primary key,
  queued_at timestamptz not null default now()
);
alter table public.workspace_storage_cleanup enable row level security;
revoke all on public.workspace_storage_cleanup from public,anon,authenticated;
grant select,delete on public.workspace_storage_cleanup to service_role;

create table public.workspace_auth_cleanup (profile_id uuid primary key, queued_at timestamptz not null default now());
alter table public.workspace_auth_cleanup enable row level security;
revoke all on public.workspace_auth_cleanup from public,anon,authenticated;
grant select,delete on public.workspace_auth_cleanup to service_role;

create function public.workspace_storage_path_available(path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists(select 1 from public.workspace_storage_cleanup where object_path=path)
$$;
revoke execute on function public.workspace_storage_path_available(text) from public,anon,authenticated;
grant execute on function public.workspace_storage_path_available(text) to authenticated;
create policy workspace_no_queued_upload on storage.objects as restrictive for insert to authenticated
  with check (bucket_id <> 'ticket-attachments' or public.workspace_storage_path_available(name));

create function public.workspace_command(command text, args jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor public.profiles := public.require_actor(array['admin','staff']);
  target uuid := coalesce(nullif(args->>'p_ticket','')::uuid,nullif(args->>'p_id','')::uuid);
  ticket public.tickets;
  group_record public.spaces;
  category public.ticket_categories;
  reason text := btrim(coalesce(args->>'p_reason',''));
  note text := btrim(coalesce(args->>'p_body',''));
  private_note boolean := coalesce((args->>'p_internal')::boolean,false);
  from_space boolean := coalesce((args->>'p_space_view')::boolean,false);
  new_space uuid;
  catalog regclass;
  owner_ids uuid[];
  archived_id uuid;
begin
  if command='add_ticket_comment' then
    select * into strict ticket from public.tickets where id=target and archived_at is null for update;
    select * into group_record from public.spaces where id=ticket.space_id for update;
    if group_record.archived_at is not null or char_length(note) not between 1 and 10000 or
       (from_space and (private_note or not public.can_read_space(ticket.space_id))) or
       (not from_space and not public.can_read_ticket(target)) or
       (actor.role='staff' and (group_record.permission='view' or (private_note and group_record.permission='comment')))
    then raise exception 'This reply is unavailable or outside your access' using errcode='42501'; end if;
    insert into public.ticket_comments(ticket_id,author_id,actor_name,body,internal) values(target,actor.id,actor.full_name,note,private_note);
    update public.tickets set updated_at=now() where id=target;
    perform public.log_event(actor,target,case when private_note then 'Internal note added' else 'Public reply added' end,'',private_note);
    if not private_note then
      insert into public.notifications(recipient_id,ticket_id,title,message)
      select p.id,target,'New ticket reply',ticket.number from public.profiles p where p.active and p.id<>actor.id
        and (p.id=ticket.requester_id or exists(select 1 from public.ticket_assignments a
          where a.ticket_id=target and a.assignee_id=p.id and a.effective_from is not null and a.ended_at is null));
    end if;
    return null;
  end if;
  if actor.role <> 'admin' then raise exception 'Administrator access required' using errcode='42501'; end if;
  if command in ('edit_ticket','update_ticket_priority','archive_ticket','restore_ticket','delete_ticket') then
    select * into strict ticket from public.tickets where id=target for update;
    if command in ('edit_ticket','update_ticket_priority') and (ticket.archived_at is not null or
      exists(select 1 from public.spaces where id=ticket.space_id and archived_at is not null))
    then raise exception 'Restore the ticket and Space before editing'; end if;
  end if;
  case command
    when 'purge_archive_and_activity' then
      for archived_id in select id from public.tickets where archived_at is not null order by id loop
        perform public.workspace_command('delete_ticket',jsonb_build_object('p_ticket',archived_id));
      end loop;
      for archived_id in select id from public.spaces where archived_at is not null order by id loop
        perform public.workspace_space_mutation('delete',jsonb_build_object('id',archived_id));
      end loop;
      delete from public.notifications where archived_at is not null;
      delete from public.activity_logs;
      delete from public.ticket_assignments where effective_from is null or ended_at is not null;
      delete from public.ticket_status_history h where
        not exists(select 1 from public.ticket_attachments a where a.review_history_id=h.id)
        and not exists(select 1 from public.tickets t where t.id=h.ticket_id and t.status='In Progress'
          and h.id=(select last.id from public.ticket_status_history last where last.ticket_id=t.id
            and last.new_status='In Progress' order by last.created_at desc,last.id limit 1));
      insert into public.workspace_auth_cleanup(profile_id)
        select id from public.profiles where archived_at is not null on conflict do nothing;
      delete from public.profiles where archived_at is not null;
      delete from public.departments where archived_at is not null;
      delete from public.ticket_categories where archived_at is not null;
    when 'edit_ticket' then
      select * into category from public.ticket_categories where id=nullif(args->>'p_category','')::uuid and (active or id=ticket.category_id) and archived_at is null;
      if nullif(args->>'p_category','') is not null and category.id is null then raise exception 'Category unavailable'; end if;
      new_space := case when ticket.kind='group' then nullif(args->>'p_space','')::uuid else null end;
      update public.tickets set subject=btrim(args->>'p_subject'),description=btrim(coalesce(args->>'p_description','')),
        priority=(args->>'p_priority')::public.ticket_priority,category_id=category.id,category_name=coalesce(category.name,'Uncategorized'),
        space_id=new_space,space_list_id=case when space_id is not distinct from new_space then space_list_id end,
        resolution_due_at=coalesce((args->>'p_resolution_due')::timestamp at time zone 'Asia/Manila',resolution_due_at),
        resolution_date_only=case when args->>'p_resolution_due' is not null then false else resolution_date_only end
        where id=target;
      owner_ids := array(select value::uuid from jsonb_array_elements_text(args->'p_assignees'));
      perform public.workspace_replace_assignees(target,owner_ids);
      perform public.log_event(actor,target,'Ticket edited',ticket.number);
    when 'update_ticket_priority' then
      update public.tickets set priority=(args->>'p_priority')::public.ticket_priority where id=target;
      perform public.log_event(actor,target,'Priority updated',ticket.priority::text||' → '||(args->>'p_priority'));
    when 'archive_ticket' then
      update public.tickets set archived_at=now(),archived_by=actor.id where id=target;
      perform public.log_event(actor,target,'Ticket archived',ticket.number);
    when 'restore_ticket' then
      update public.tickets set archived_at=null,archived_by=null,archive_reason=null where id=target;
      perform public.log_event(actor,target,'Ticket restored',ticket.number);
    when 'delete_ticket' then
      insert into public.workspace_storage_cleanup(object_path)
        select object_path from public.ticket_attachments where ticket_id=target on conflict do nothing;
      delete from public.ticket_attachments where ticket_id=target;
      delete from public.notifications where ticket_id=target;
      delete from public.ticket_comments where ticket_id=target;
      delete from public.ticket_resolutions where ticket_id=target;
      delete from public.ticket_status_history where ticket_id=target;
      delete from public.ticket_assignments where ticket_id=target;
      update public.activity_logs set ticket_id=null where ticket_id=target;
      delete from public.tickets where id=target;
      perform public.log_event(actor,null,'Ticket deleted',ticket.number,true);
    when 'delete_profile','delete_department','delete_category','restore_directory_record' then
      catalog := case
        when command='delete_profile' or args->>'p_kind'='user' then 'public.profiles'::regclass
        when command='delete_department' or args->>'p_kind'='department' then 'public.departments'::regclass
        when command='delete_category' or args->>'p_kind'='category' then 'public.ticket_categories'::regclass end;
      if catalog is null then raise exception 'Invalid directory'; end if;
      if command='restore_directory_record' then
        execute format('update %s set active=coalesce(was_active,false),was_active=null,archived_at=null,archived_by=null,archive_reason=null where id=$1 and archived_at is not null',catalog) using target;
      else
        if char_length(reason) not between 1 and 1000 then raise exception 'Enter an archive reason'; end if;
        if (catalog='public.profiles'::regclass and (target=actor.id or exists (
          select 1 from public.ticket_assignments a join public.tickets t on t.id=a.ticket_id
          where a.assignee_id=target and a.effective_from is not null and a.ended_at is null and t.archived_at is null
          and t.status not in ('Resolved','Closed')
        ))) or (catalog='public.departments'::regclass and (
          exists(select 1 from public.tickets where department_id=target) or exists(select 1 from public.profiles where department_id=target)
        )) or (catalog='public.ticket_categories'::regclass and exists(select 1 from public.tickets where category_id=target))
        then raise exception 'Reassign active references before archiving'; end if;
        execute format('update %s set was_active=active,active=false,archived_at=now(),archived_by=$2,archive_reason=$3 where id=$1 and archived_at is null',catalog)
          using target,actor.id,reason;
      end if;
      perform public.log_event(actor,null,case when command='restore_directory_record' then 'Directory record restored' else 'Directory record archived' end,reason,true);
    else raise exception 'This operation is unavailable in hosted mode';
  end case;
  return null;
exception when foreign_key_violation then
  raise exception 'This operation would leave a retained record without its linked account, ticket or directory entry';
end $$;

revoke execute on function public.workspace_space_comments(uuid),public.workspace_space_mutation(text,jsonb),public.workspace_command(text,jsonb)
  from public,anon,authenticated;
grant execute on function public.workspace_space_comments(uuid),public.workspace_space_mutation(text,jsonb),public.workspace_command(text,jsonb)
  to authenticated;

create function public.workspace_account_guard(target uuid, next_role text, enabled boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare actor public.profiles := public.require_actor(array['admin']);
begin
  if next_role not in ('admin','staff') or enabled is null then raise exception 'Invalid account role or activation'; end if;
  if target is null then return; end if;
  if target=actor.id or not exists(select 1 from public.profiles where id=target and archived_at is null)
    then raise exception 'This account cannot be edited'; end if;
  if (not enabled or next_role<>'staff') and exists (
    select 1 from public.ticket_assignments a join public.tickets t on t.id=a.ticket_id
    where a.assignee_id=target and a.effective_from is not null and a.ended_at is null
      and t.archived_at is null and t.status not in ('Resolved','Closed')
  ) then raise exception 'Reassign this account’s active tickets before changing access'; end if;
end $$;
revoke execute on function public.workspace_account_guard(uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.workspace_account_guard(uuid,text,boolean) to authenticated;
grant update (full_name,email,role,active) on public.profiles to service_role;

create function public.workspace_self_profile() returns jsonb
language sql stable security definer set search_path = '' as $$
  select to_jsonb(p) || jsonb_build_object('active',p.active and p.archived_at is null and p.role in ('admin','staff'))
  from public.profiles p where p.id=auth.uid()
$$;
revoke execute on function public.workspace_self_profile() from public,anon,authenticated;
grant execute on function public.workspace_self_profile() to authenticated;

alter function public.add_ticket_comment(uuid,text,boolean) rename to add_legacy_ticket_comment;
revoke execute on function public.add_legacy_ticket_comment(uuid,text,boolean) from public,anon,authenticated;
create function public.add_ticket_comment(p_ticket uuid,p_body text,p_internal boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if exists(select 1 from public.tickets where id=p_ticket and workflow_version='workspace') then
    perform public.workspace_command('add_ticket_comment',jsonb_build_object('p_ticket',p_ticket,'p_body',p_body,'p_internal',p_internal));
  else perform public.add_legacy_ticket_comment(p_ticket,p_body,p_internal); end if;
end $$;
revoke execute on function public.add_ticket_comment(uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.add_ticket_comment(uuid,text,boolean) to authenticated;

create function public.workspace_inbox() returns setof public.notifications
language plpgsql security definer set search_path = '' as $$
declare actor public.profiles := public.require_actor(array['admin','staff']);
begin
  if actor.role='staff' then
    insert into public.notifications(recipient_id,ticket_id,title,message,event_key,event_type,created_at)
    select actor.id,t.id,
      case when t.resolution_due_at<now() then 'Resolution deadline overdue' else 'Resolution deadline approaching' end,
      t.number||' · '||t.subject,
      'deadline:'||actor.id::text||':'||t.id::text||':'||extract(epoch from t.resolution_due_at)::text
        ||case when t.resolution_due_at<now() then ':late' else ':upcoming' end,
      'resolution_deadline',case when t.resolution_due_at<now() then t.resolution_due_at
        else greatest(t.created_at,t.resolution_due_at-interval '1 day') end
    from public.tickets t left join public.spaces s on s.id=t.space_id
    where t.workflow_version='workspace' and t.archived_at is null
      and t.status not in ('Resolved','Closed') and (t.kind='individual' or s.archived_at is null)
      and public.can_read_ticket(t.id)
      and (t.resolution_due_at at time zone 'Asia/Manila')::date <= (now() at time zone 'Asia/Manila')::date+1
    on conflict(event_key) do nothing;
  end if;
  return query select n.* from public.notifications n join public.tickets t on t.id=n.ticket_id
    left join public.spaces s on s.id=t.space_id
    where n.recipient_id=actor.id and public.can_read_ticket(n.ticket_id)
      and (n.event_type is distinct from 'resolution_deadline' or (
        t.status not in ('Resolved','Closed') and t.archived_at is null and (t.kind='individual' or s.archived_at is null)
        and n.event_key='deadline:'||actor.id::text||':'||t.id::text||':'||extract(epoch from t.resolution_due_at)::text
          ||case when t.resolution_due_at<now() then ':late' else ':upcoming' end
      )) order by n.created_at desc,n.id;
end $$;
revoke execute on function public.workspace_inbox() from public,anon,authenticated;
grant execute on function public.workspace_inbox() to authenticated;


create or replace function public.workspace_create_ticket(title text, body text, category uuid, importance public.ticket_priority,
  ticket_kind text, space uuid, list uuid, owners uuid[], due_on date, due_time time, labels text[] default '{}')
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor public.profiles := public.require_actor(array['admin']);
  department_name text;
  routing_id uuid;
  category_name text := 'Uncategorized';
  deadline timestamptz;
  target uuid;
begin
  select id,name into routing_id,department_name from public.departments where active and archived_at is null
    order by (id is not distinct from actor.department_id) desc,(name='Information Technology') desc,name,id limit 1;
  if not found then raise exception 'Select an active department for your account'; end if;
  if category is not null then
    select name into category_name from public.ticket_categories where id = category and active and archived_at is null;
    if not found then raise exception 'Select an active category'; end if;
  end if;
  if due_on is null or due_on < (now() at time zone 'Asia/Manila')::date then
    raise exception 'Choose today or a future due date';
  end if;
  if importance is null then raise exception 'Select a priority'; end if;
  if exists (select 1 from unnest(labels) as label(value) where coalesce(char_length(btrim(value)),0) not between 1 and 40) then
    raise exception 'Enter tags from 1 to 40 characters';
  end if;
  deadline := (due_on + coalesce(due_time,time '23:59:59.999')) at time zone 'Asia/Manila';
  insert into public.tickets(subject,description,requester_id,requester_name,requester_email,created_by,
    department_id,department_name,category_id,category_name,priority,response_due_at,resolution_due_at,
    resolution_date_only,kind,space_id,space_list_id,tags,workflow_version)
  select btrim(title),btrim(coalesce(body,'')),actor.id,actor.full_name,actor.email,actor.id,
    routing_id,department_name,category,category_name,importance,
    now() + make_interval(hours=>s.response_hours),deadline,due_time is null,ticket_kind,space,list,
    array(select label from (
      select distinct on (lower(btrim(value))) btrim(value) as label, ordinal
      from unnest(labels) with ordinality as input(value,ordinal) order by lower(btrim(value)),ordinal
    ) unique_tags order by ordinal), 'workspace'
  from public.system_settings s where s.id returning id into strict target;
  perform public.workspace_replace_assignees(target,owners);
  insert into public.ticket_status_history(ticket_id,new_status,changed_by,actor_name,workflow_version)
    values (target,'Open',actor.id,actor.full_name,'workspace');
  perform public.log_event(actor,target,'Ticket submitted',btrim(title));
  return target;
end
$$;


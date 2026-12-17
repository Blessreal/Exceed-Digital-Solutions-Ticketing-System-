-- Workspace operations are versioned separately from the legacy ticket RPCs.
create or replace function public.require_actor(needed text[] default null) returns public.profiles
language plpgsql stable security definer set search_path = '' as $$
declare actor public.profiles;
begin
  select * into actor from public.profiles where id = auth.uid() and active and archived_at is null;
  if not found or (needed is not null and not (actor.role = any(needed))) then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  return actor;
end
$$;

create or replace function public.staff_workload()
returns table(id uuid, full_name text, active_count bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_actor(array['admin']);
  return query
    select p.id,p.full_name,count(owned.ticket_id)
    from public.profiles p
    left join (
      select t.id as ticket_id,t.assignee_id
      from public.tickets t where t.workflow_version = 'legacy' and t.archived_at is null
        and t.status not in ('Resolved','Closed')
      union all
      select t.id,a.assignee_id
      from public.tickets t join public.ticket_assignments a on a.ticket_id = t.id
      left join public.spaces s on s.id = t.space_id
      where t.workflow_version = 'workspace' and t.archived_at is null and t.status not in ('Resolved','Closed')
        and a.effective_from is not null and a.ended_at is null
        and (t.kind = 'individual' or (s.id is not null and s.archived_at is null))
    ) owned on owned.assignee_id = p.id
    where p.active and p.archived_at is null and p.role in ('staff','support')
    group by p.id,p.full_name order by count(owned.ticket_id),p.full_name;
end
$$;

create function public.workspace_save_space(target uuid, title text, summary text, mark text,
  shade text, private_space boolean, access_level text, members uuid[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor public.profiles := public.require_actor(array['admin']);
  space_id_to_save uuid;
  eligible_count integer;
begin
  if members is null then raise exception 'Supply the Space membership list'; end if;
  if target is not null then
    perform 1 from public.spaces where id = target and archived_at is null for update;
    if not found then raise exception 'Space unavailable'; end if;
  end if;
  perform 1 from public.profiles p where p.id = any(members) order by p.id for update;
  select count(*) into eligible_count from public.profiles p
    where p.id = any(members) and p.active and p.archived_at is null and p.role = 'staff';
  if eligible_count <> cardinality(members) then raise exception 'Select unique eligible active Staff'; end if;
  if target is null then
    insert into public.spaces(name,description,icon,color,is_private,permission,created_by)
      values(btrim(title),btrim(summary),mark,shade,private_space,access_level,actor.id)
      returning id into space_id_to_save;
  else
    if exists (
      select 1 from public.tickets t join public.ticket_assignments a on a.ticket_id = t.id
      where t.space_id = target and t.archived_at is null and t.status not in ('Resolved','Closed')
        and a.effective_from is not null and a.ended_at is null and not (a.assignee_id = any(members))
    ) then raise exception 'Reassign active group tickets before removing members'; end if;
    update public.spaces set name = btrim(title), description = btrim(summary), icon = mark, color = shade,
      is_private = private_space, permission = access_level where id = target returning id into space_id_to_save;
  end if;
  delete from public.space_members where space_id = space_id_to_save and not (profile_id = any(members));
  insert into public.space_members (space_id,profile_id,added_by)
    select space_id_to_save,id,actor.id from unnest(members) as member(id) on conflict do nothing;
  insert into public.activity_logs (actor_id,actor_name,action,details,internal,target_type,target_key)
    values (actor.id,actor.full_name,'Space saved',btrim(title),true,'space',space_id_to_save::text);
  return space_id_to_save;
end
$$;

create function public.workspace_space_tickets(target uuid)
returns table (id uuid, number text, subject text, status public.ticket_status, space_list_id uuid, resolution_due_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select t.id, t.number, t.subject, t.status, t.space_list_id, t.resolution_due_at
  from public.tickets t join public.spaces s on s.id = t.space_id
  where t.space_id = target and t.kind = 'group' and t.workflow_version = 'workspace'
    and t.archived_at is null and s.archived_at is null and public.can_read_space(target)
  order by t.created_at desc, t.id
$$;

create function public.workspace_replace_assignees(target uuid, owners uuid[], reason text default '')
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor public.profiles := public.require_actor(array['admin']);
  ticket public.tickets;
  eligible_count integer;
  member_count integer;
  moment timestamptz := statement_timestamp();
begin
  select * into ticket from public.tickets where id = target and workflow_version = 'workspace' for update;
  if not found or ticket.archived_at is not null then raise exception 'Ticket unavailable'; end if;
  if coalesce(cardinality(owners), 0) = 0 then raise exception 'Select at least one assignee'; end if;
  if ticket.kind = 'group' then
    perform 1 from public.spaces where id = ticket.space_id and archived_at is null for update;
    if not found then raise exception 'Space unavailable'; end if;
    select count(*) into member_count from public.space_members m
      join public.profiles p on p.id = m.profile_id and p.active and p.archived_at is null and p.role = 'staff'
      where m.space_id = ticket.space_id;
    if member_count > 1 and cardinality(owners) < 2 then raise exception 'Select at least two Space members'; end if;
  end if;
  perform 1 from public.profiles p where p.id = any(owners) order by p.id for update;
  select count(*) into eligible_count from public.profiles p
  where p.id = any(owners) and p.role = 'staff' and p.active and p.archived_at is null
    and (ticket.kind = 'individual' or exists (
      select 1 from public.space_members m where m.space_id = ticket.space_id and m.profile_id = p.id
    ));
  if eligible_count <> cardinality(owners) then raise exception 'Select unique eligible active Staff'; end if;

  with ended as (
    update public.ticket_assignments
    set ended_at = greatest(moment, effective_from), ended_by = actor.id, end_reason = left(coalesce(reason,''), 2000)
    where ticket_id = target and effective_from is not null and ended_at is null and not (assignee_id = any(owners))
    returning assignee_name
  )
  insert into public.activity_logs(ticket_id,actor_id,actor_name,action,details)
    select target,actor.id,actor.full_name,'Assignee removed',ended.assignee_name from ended;

  with added as (
    insert into public.ticket_assignments(ticket_id,assignee_id,assigned_by,assignee_name,actor_name,remarks,effective_from)
    select target,p.id,actor.id,p.full_name,actor.full_name,left(coalesce(reason,''),2000),moment
    from public.profiles p where p.id = any(owners)
    on conflict (ticket_id,assignee_id) where effective_from is not null and ended_at is null do nothing
    returning id,assignee_id,assignee_name
  ), logged as (
    insert into public.activity_logs(ticket_id,actor_id,actor_name,action,details)
    select target,actor.id,actor.full_name,'Ticket assigned',added.assignee_name from added
  )
  insert into public.notifications(recipient_id,ticket_id,title,message,event_type,event_key)
    select assignee_id,target,'Ticket assigned',ticket.number,'assignment','assignment:' || id::text from added;
end
$$;

create function public.workspace_move_ticket(target uuid, destination uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor public.profiles := public.require_actor(array['admin','staff']);
  ticket public.tickets;
  group_permission text;
begin
  select * into ticket from public.tickets
    where id = target and workflow_version = 'workspace' and kind = 'group' and archived_at is null
      and public.can_read_ticket(id) for update;
  if not found then raise exception 'Ticket unavailable'; end if;
  select permission into group_permission from public.spaces
    where id = ticket.space_id and archived_at is null for update;
  if not found or not public.can_read_ticket(target) or (actor.role = 'staff' and group_permission <> 'full-edit') then
    raise exception 'You cannot organize this ticket' using errcode = '42501';
  end if;
  if destination is not null and not exists (
    select 1 from public.space_lists where id = destination and space_id = ticket.space_id
  ) then raise exception 'Select a List in the same Space'; end if;
  if ticket.space_list_id is distinct from destination then
    update public.tickets set space_list_id = destination where id = target;
    perform public.log_event(actor,target,'Ticket list changed',coalesce(destination::text,'Space root'));
  end if;
end
$$;

create function public.workspace_create_ticket(title text, body text, category uuid, importance public.ticket_priority,
  ticket_kind text, space uuid, list uuid, owners uuid[], due_on date, due_time time, labels text[] default '{}')
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor public.profiles := public.require_actor(array['admin']);
  department_name text;
  category_name text := 'Uncategorized';
  deadline timestamptz;
  target uuid;
begin
  select name into department_name from public.departments where id = actor.department_id and active and archived_at is null;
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
    actor.department_id,department_name,category,category_name,importance,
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

-- Keep the existing signatures for legacy clients while excluding workspace tickets.
alter function public.assign_ticket(uuid,uuid,text) rename to assign_legacy_ticket;
alter function public.change_ticket_status(uuid,public.ticket_status,text,text,text) rename to change_legacy_ticket_status;
revoke execute on function public.assign_legacy_ticket(uuid,uuid,text),
  public.change_legacy_ticket_status(uuid,public.ticket_status,text,text,text) from public, anon, authenticated;

create function public.assign_ticket(p_ticket uuid, p_staff uuid, p_remarks text default '')
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_actor(array['admin']);
  perform 1 from public.tickets where id = p_ticket and workflow_version = 'legacy' and archived_at is null for update;
  if not found then raise exception 'Legacy ticket unavailable'; end if;
  perform public.assign_legacy_ticket(p_ticket,p_staff,p_remarks);
end
$$;

create function public.change_ticket_status(p_ticket uuid, p_status public.ticket_status, p_remarks text default '',
  p_resolution text default null, p_actions text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_actor(array['admin','support']);
  perform 1 from public.tickets where id = p_ticket and workflow_version = 'legacy' and archived_at is null
    and public.can_read_ticket(id) for update;
  if not found then raise exception 'Legacy ticket unavailable' using errcode = '42501'; end if;
  perform public.change_legacy_ticket_status(p_ticket,p_status,p_remarks,p_resolution,p_actions);
end
$$;

create function public.workspace_change_status(target uuid, next_status public.ticket_status,
  remarks text default '', resolution text default null, actions text default null, board_move boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor public.profiles := public.require_actor(array['admin','staff']);
  ticket public.tickets;
  group_permission text;
  permitted boolean;
  event_id uuid;
  note text := btrim(coalesce(remarks,''));
begin
  select * into ticket from public.tickets
    where id = target and workflow_version = 'workspace' and archived_at is null
      and public.can_read_ticket(id) for update;
  if not found then raise exception 'Ticket unavailable' using errcode = '42501'; end if;
  if ticket.kind = 'group' then
    select permission into group_permission from public.spaces
      where id = ticket.space_id and archived_at is null for update;
    if not found or not public.can_read_ticket(target)
      or (actor.role = 'staff' and group_permission not in ('edit','full-edit')) then
      raise exception 'Space permission does not allow status changes' using errcode = '42501';
    end if;
  end if;
  permitted := case
    when actor.role = 'admin' and board_move then next_status <> 'Closed'
      and next_status <> case when ticket.status = 'Closed' then 'Resolved'::public.ticket_status else ticket.status end
    when ticket.status = 'Open' then actor.role = 'staff' and next_status = 'Assigned'
    when ticket.status = 'Assigned' then next_status = 'In Progress'
    when ticket.status in ('In Progress','On Hold') then
      next_status in ('In Progress','On Hold','Resolved') and next_status <> ticket.status
    when ticket.status in ('Resolved','Closed') then actor.role = 'admin' and (
      (ticket.status = 'Resolved' and next_status = 'Closed')
      or (next_status = 'Open' and (select allow_reopen from public.system_settings where id))
    )
    else false end;
  if permitted is not true then raise exception 'This status transition is not allowed'; end if;
  if char_length(note) > 2000 or (next_status = 'On Hold' and note = '') then
    raise exception 'Revision requires a note of up to 2,000 characters';
  end if;
  if next_status = 'Resolved' then
    if coalesce(char_length(btrim(resolution)),0) not between 1 and 10000
      or coalesce(char_length(btrim(actions)),0) not between 1 and 10000 then
      raise exception 'Enter a resolution summary and actions taken';
    end if;
    insert into public.ticket_resolutions(ticket_id,resolved_by,actor_name,description,actions,remarks)
    values (target,actor.id,actor.full_name,btrim(resolution),btrim(actions),note);
  end if;
  update public.tickets set status = next_status,
    responded_at = case when next_status = 'Open' then null when next_status in ('In Progress','On Hold','Resolved')
      then coalesce(responded_at,now()) else responded_at end,
    resolved_at = case when next_status = 'Resolved' then now() when next_status = 'Closed' then resolved_at else null end
    where id = target;
  insert into public.ticket_status_history(ticket_id,previous_status,new_status,changed_by,actor_name,remarks,workflow_version)
    values (target,ticket.status,next_status,actor.id,actor.full_name,note,'workspace') returning id into event_id;
  perform public.log_event(actor,target,'Ticket status updated',ticket.status::text || ' → ' || next_status::text);
  insert into public.notifications(recipient_id,ticket_id,title,message,event_type,event_key)
    select p.id,target,'Ticket status updated',ticket.number,'status','status:' || event_id::text || ':' || p.id::text
    from public.profiles p
    where p.active and p.archived_at is null and p.id <> actor.id and (
      p.id = ticket.requester_id or exists (
        select 1 from public.ticket_assignments a where a.ticket_id = target and a.assignee_id = p.id
          and a.effective_from is not null and a.ended_at is null
      )
    );
end
$$;

revoke execute on function public.workspace_save_space(uuid,text,text,text,text,boolean,text,uuid[]),
  public.workspace_space_tickets(uuid), public.workspace_replace_assignees(uuid,uuid[],text),
  public.workspace_create_ticket(text,text,uuid,public.ticket_priority,text,uuid,uuid,uuid[],date,time,text[]),
  public.workspace_move_ticket(uuid,uuid), public.assign_ticket(uuid,uuid,text),
  public.change_ticket_status(uuid,public.ticket_status,text,text,text),
  public.workspace_change_status(uuid,public.ticket_status,text,text,text,boolean) from public, anon, authenticated;
grant execute on function public.workspace_save_space(uuid,text,text,text,text,boolean,text,uuid[]),
  public.workspace_space_tickets(uuid), public.workspace_replace_assignees(uuid,uuid[],text),
  public.workspace_create_ticket(text,text,uuid,public.ticket_priority,text,uuid,uuid,uuid[],date,time,text[]),
  public.workspace_move_ticket(uuid,uuid), public.assign_ticket(uuid,uuid,text),
  public.change_ticket_status(uuid,public.ticket_status,text,text,text),
  public.workspace_change_status(uuid,public.ticket_status,text,text,text,boolean) to authenticated;

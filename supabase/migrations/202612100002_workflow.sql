create function public.require_actor(needed text[] default null) returns public.profiles
language plpgsql stable security definer set search_path='' as $$
declare actor public.profiles;
begin
  select * into actor from public.profiles where id=auth.uid() and active;
  if not found or (needed is not null and not(actor.role=any(needed))) then
    raise exception 'Access denied' using errcode='42501';
  end if;
  return actor;
end $$;

create function public.log_event(actor public.profiles, target uuid, event text, summary text default '', private_event boolean default false)
returns void language sql security definer set search_path='' as $$
  insert into public.activity_logs(actor_id,actor_name,ticket_id,action,details,internal)
  values(actor.id,actor.full_name,target,event,summary,private_event)
$$;

create function public.submit_ticket(p_subject text,p_description text,p_category uuid,p_priority public.ticket_priority,
  p_path text default null,p_filename text default null) returns uuid
language plpgsql security definer set search_path='' as $$
declare actor public.profiles; ticket public.tickets; config public.system_settings; dept text; category text;
begin
  actor:=public.require_actor(array['employee']);
  select name into dept from public.departments where id=actor.department_id and active;
  select name into category from public.ticket_categories where id=p_category and active;
  if dept is null or category is null then raise exception 'An active department and category are required'; end if;
  select * into strict config from public.system_settings where id;
  insert into public.tickets(subject,description,category_id,category_name,priority,department_id,department_name,
    requester_id,requester_name,requester_email,response_due_at,resolution_due_at)
  values(trim(p_subject),trim(p_description),p_category,category,p_priority,actor.department_id,dept,
    actor.id,actor.full_name,actor.email,now()+make_interval(hours=>config.response_hours),now()+make_interval(hours=>config.resolution_hours))
  returning * into ticket;
  if p_path is not null then
    if split_part(p_path,'/',1)<>actor.id::text or not exists(
      select 1 from storage.objects where bucket_id='ticket-attachments' and name=p_path
    ) or nullif(trim(p_filename),'') is null or char_length(p_filename)>255 then
      raise exception 'Attachment is invalid';
    end if;
    insert into public.ticket_attachments(ticket_id,uploaded_by,object_path,filename)
    values(ticket.id,actor.id,p_path,p_filename);
  end if;
  insert into public.ticket_status_history(ticket_id,new_status,changed_by,actor_name)
  values(ticket.id,'Open',actor.id,actor.full_name);
  insert into public.notifications(recipient_id,ticket_id,title,message)
  values(actor.id,ticket.id,'Ticket submitted',ticket.number||' was received.');
  perform public.log_event(actor,ticket.id,'Ticket submitted',ticket.number);
  return ticket.id;
end $$;

create function public.staff_workload() returns table(id uuid,full_name text,active_count bigint)
language plpgsql stable security definer set search_path='' as $$
begin
  perform public.require_actor(array['admin']);
  return query select p.id,p.full_name,count(t.id) from public.profiles p left join public.tickets t
    on t.assignee_id=p.id and t.status not in ('Resolved','Closed')
    where p.active and p.role='support' group by p.id,p.full_name order by count(t.id),p.full_name;
end $$;

create function public.assign_ticket(p_ticket uuid,p_staff uuid,p_remarks text default '') returns void
language plpgsql security definer set search_path='' as $$
declare actor public.profiles; staff public.profiles; ticket public.tickets; next_status public.ticket_status;
begin
  actor:=public.require_actor(array['admin']);
  select * into strict ticket from public.tickets where id=p_ticket for update;
  select * into staff from public.profiles where id=p_staff and active and role='support' for update;
  if not found then raise exception 'Select an active support staff member'; end if;
  if ticket.status in ('Resolved','Closed') or ticket.assignee_id=p_staff then raise exception 'This assignment is unavailable'; end if;
  next_status:=case when ticket.status='Open' then 'Assigned'::public.ticket_status else ticket.status end;
  update public.tickets set assignee_id=staff.id,assignee_name=staff.full_name,status=next_status where id=ticket.id;
  insert into public.ticket_assignments(ticket_id,assignee_id,assigned_by,assignee_name,actor_name,remarks)
  values(ticket.id,staff.id,actor.id,staff.full_name,actor.full_name,left(coalesce(p_remarks,''),2000));
  if next_status<>ticket.status then
    insert into public.ticket_status_history(ticket_id,previous_status,new_status,changed_by,actor_name)
    values(ticket.id,ticket.status,next_status,actor.id,actor.full_name);
  end if;
  insert into public.notifications(recipient_id,ticket_id,title,message)
  values (staff.id,ticket.id,'Ticket assigned',ticket.number||' was assigned to you.'),
    (ticket.requester_id,ticket.id,'Ticket assigned',ticket.number||' was assigned to support.');
  perform public.log_event(actor,ticket.id,'Ticket assigned',staff.full_name);
end $$;

create function public.change_ticket_status(p_ticket uuid,p_status public.ticket_status,p_remarks text default '',
  p_resolution text default null,p_actions text default null) returns void
language plpgsql security definer set search_path='' as $$
declare actor public.profiles; ticket public.tickets; config public.system_settings; permitted boolean; event text;
begin
  actor:=public.require_actor(array['admin','support']);
  select * into ticket from public.tickets where id=p_ticket and public.can_read_ticket(id) for update;
  if not found or (actor.role='support' and ticket.assignee_id is distinct from actor.id) then
    raise exception 'Ticket unavailable' using errcode='42501';
  end if;
  select * into strict config from public.system_settings where id;
  permitted:=case
    when p_status='Open' then actor.role='admin' and config.allow_reopen and ticket.status in ('Resolved','Closed')
    when p_status='Closed' then actor.role='admin' and ticket.status='Resolved'
    when p_status='In Progress' then ticket.status in ('Assigned','On Hold')
    when p_status='On Hold' then ticket.status='In Progress'
    when p_status='Resolved' then ticket.status in ('In Progress','On Hold')
    else false end;
  if permitted is not true then raise exception 'Status transition is unavailable'; end if;
  if p_status='Resolved' then
    if nullif(trim(p_resolution),'') is null or nullif(trim(p_actions),'') is null
      or char_length(p_resolution)>10000 or char_length(p_actions)>10000 then
      raise exception 'A resolution and actions taken are required (10,000 characters maximum each)';
    end if;
    insert into public.ticket_resolutions(ticket_id,resolved_by,actor_name,description,actions,remarks)
    values(ticket.id,actor.id,actor.full_name,trim(p_resolution),trim(p_actions),left(coalesce(p_remarks,''),2000));
  end if;
  update public.tickets set status=p_status,
    assignee_id=case when p_status='Open' then null else assignee_id end,
    assignee_name=case when p_status='Open' then null else assignee_name end,
    responded_at=case when p_status='Open' then null when p_status='In Progress' then coalesce(responded_at,now()) else responded_at end,
    resolved_at=case when p_status='Open' then null when p_status='Resolved' then now() else resolved_at end,
    response_due_at=case when p_status='Open' then now()+make_interval(hours=>config.response_hours) else response_due_at end,
    resolution_due_at=case when p_status='Open' then now()+make_interval(hours=>config.resolution_hours) else resolution_due_at end
  where id=ticket.id;
  insert into public.ticket_status_history(ticket_id,previous_status,new_status,changed_by,actor_name,remarks)
  values(ticket.id,ticket.status,p_status,actor.id,actor.full_name,left(coalesce(p_remarks,''),2000));
  event:=case p_status when 'Resolved' then 'Ticket resolved' when 'Closed' then 'Ticket closed'
    when 'Open' then 'Ticket reopened' else 'Ticket status updated' end;
  insert into public.notifications(recipient_id,ticket_id,title,message)
  select recipient,ticket.id,event,ticket.number||' is now '||p_status::text||'.'
  from (select distinct unnest(array[ticket.requester_id,ticket.assignee_id]) recipient) as recipients
  where recipient is not null;
  perform public.log_event(actor,ticket.id,event,ticket.status::text||' to '||p_status::text);
end $$;

create function public.add_ticket_comment(p_ticket uuid,p_body text,p_internal boolean default false) returns void
language plpgsql security definer set search_path='' as $$
declare actor public.profiles;
begin
  actor:=public.require_actor();
  if not public.can_read_ticket(p_ticket) or (p_internal and actor.role='employee') then
    raise exception 'Comment access denied' using errcode='42501';
  end if;
  insert into public.ticket_comments(ticket_id,author_id,actor_name,body,internal)
  values(p_ticket,actor.id,actor.full_name,trim(p_body),p_internal);
  perform public.log_event(actor,p_ticket,case when p_internal then 'Internal note added' else 'Comment added' end,'',p_internal);
end $$;

create function public.read_notifications(p_id uuid default null) returns void
language plpgsql security definer set search_path='' as $$
declare actor public.profiles;
begin
  actor:=public.require_actor();
  update public.notifications set read_at=now() where recipient_id=actor.id and read_at is null and (p_id is null or id=p_id);
end $$;

create function public.manage_department(p_id uuid,p_name text,p_active boolean) returns void
language plpgsql security definer set search_path='' as $$
declare actor public.profiles;
begin
  actor:=public.require_actor(array['admin']);
  if char_length(trim(p_name)) not between 1 and 120 then raise exception 'Enter a department name'; end if;
  if p_id is null then insert into public.departments(name,active) values(trim(p_name),p_active);
  else update public.departments set name=trim(p_name),active=p_active where id=p_id;
    if not found then raise exception 'Department unavailable'; end if;
  end if;
  perform public.log_event(actor,null,'Department saved',trim(p_name));
end $$;

create function public.manage_profile(p_id uuid,p_name text,p_role text,p_department uuid,p_active boolean) returns void
language plpgsql security definer set search_path='' as $$
declare actor public.profiles;
begin
  actor:=public.require_actor(array['admin']);
  if p_id=actor.id then raise exception 'Administrators cannot edit their own account'; end if;
  if char_length(trim(p_name)) not between 1 and 120 then raise exception 'Enter a full name'; end if;
  if p_active and p_role in ('employee','head') and not exists(select 1 from public.departments where id=p_department and active) then
    raise exception 'Select an active department';
  end if;
  perform 1 from public.profiles where id=p_id for update;
  if exists(select 1 from public.tickets where assignee_id=p_id and status not in ('Resolved','Closed'))
    and (not p_active or p_role<>'support') then raise exception 'Reassign active tickets first'; end if;
  update public.profiles set full_name=trim(p_name),role=p_role,department_id=p_department,active=p_active where id=p_id;
  if not found then raise exception 'Account unavailable'; end if;
  perform public.log_event(actor,null,'User updated',trim(p_name)||' ('||p_role||')'||case when p_active then ' active' else ' inactive' end);
end $$;

create function public.manage_settings(p_reopen boolean,p_response integer,p_resolution integer,p_smart boolean) returns void
language plpgsql security definer set search_path='' as $$
declare actor public.profiles;
begin
  actor:=public.require_actor(array['admin']);
  update public.system_settings set allow_reopen=p_reopen,response_hours=p_response,resolution_hours=p_resolution,
    smart_assignment=p_smart where id;
  perform public.log_event(actor,null,'System settings updated');
end $$;

revoke execute on function public.require_actor(text[]),public.log_event(public.profiles,uuid,text,text,boolean),
  public.submit_ticket(text,text,uuid,public.ticket_priority,text,text),public.staff_workload(),
  public.assign_ticket(uuid,uuid,text),public.change_ticket_status(uuid,public.ticket_status,text,text,text),
  public.add_ticket_comment(uuid,text,boolean),public.read_notifications(uuid),
  public.manage_department(uuid,text,boolean),public.manage_profile(uuid,text,text,uuid,boolean),
  public.manage_settings(boolean,integer,integer,boolean) from public,anon,authenticated;
grant execute on function public.submit_ticket(text,text,uuid,public.ticket_priority,text,text),public.staff_workload(),
  public.assign_ticket(uuid,uuid,text),public.change_ticket_status(uuid,public.ticket_status,text,text,text),
  public.add_ticket_comment(uuid,text,boolean),public.read_notifications(uuid),
  public.manage_department(uuid,text,boolean),public.manage_profile(uuid,text,text,uuid,boolean),
  public.manage_settings(boolean,integer,integer,boolean) to authenticated;

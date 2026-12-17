-- Keep historical status values and RPC signatures while enforcing the approved workspace flow.
create or replace function public.change_ticket_status(p_ticket uuid, p_status public.ticket_status, p_remarks text default '',
  p_resolution text default null, p_actions text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_actor(array['admin','support']);
  perform 1 from public.tickets where id = p_ticket and workflow_version = 'legacy' and archived_at is null
    and public.can_read_ticket(id) for update;
  if not found then raise exception 'Legacy ticket unavailable' using errcode = '42501'; end if;
  if p_status = 'Open' then raise exception 'Completed tickets cannot be reopened'; end if;
  perform public.change_legacy_ticket_status(p_ticket,p_status,p_remarks,p_resolution,p_actions);
end
$$;

create or replace function public.workspace_change_status(target uuid, next_status public.ticket_status,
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
  -- The legacy board_move argument remains callable and confers no override.
  permitted := case ticket.status
    when 'Open' then next_status = 'Assigned'
    when 'Assigned' then next_status = 'In Progress'
    when 'In Progress' then actor.role = 'admin' and next_status in ('On Hold','Resolved')
    when 'On Hold' then next_status = 'In Progress' or (actor.role = 'admin' and next_status = 'Resolved')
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
    responded_at = case when next_status in ('In Progress','On Hold','Resolved')
      then coalesce(responded_at,now()) else responded_at end,
    resolved_at = case when next_status = 'Resolved' then now() else resolved_at end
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

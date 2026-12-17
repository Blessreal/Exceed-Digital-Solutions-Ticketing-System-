alter table public.profiles add column availability text not null default 'available'
  check (availability in ('available','busy','dnd','offline'));
alter table public.ticket_attachments add column review_history_id uuid references public.ticket_status_history;
insert into public.departments(name) values ('Information Technology') on conflict (name) do nothing;

create function public.workspace_set_availability(value text) returns void
language plpgsql security definer set search_path = '' as $$
declare actor public.profiles := public.require_actor(array['admin','staff']);
begin
  update public.profiles set availability = value where id = actor.id;
end $$;

create function public.workspace_availability() returns table(id uuid, availability text)
language sql stable security definer set search_path = '' as $$
  select p.id,p.availability from public.profiles p where p.active and p.archived_at is null
    and public.current_role() in ('admin','staff') and (p.role='staff' or p.id=auth.uid())
$$;

alter policy audit_read on public.activity_logs using (
  (select public.current_role()) = 'admin'
  or (public.can_read_ticket(ticket_id) and (
    not internal or (select public.current_role()) in ('support','head')
    or ((select public.current_role()) = 'staff' and exists (
      select 1 from public.tickets t left join public.spaces s on s.id=t.space_id
      where t.id=ticket_id and (t.kind='individual' or s.permission in ('edit','full-edit'))
    ))
  ))
);

create function public.workspace_spaces() returns setof jsonb
language sql stable security definer set search_path = '' as $$
  select to_jsonb(s) || jsonb_build_object(
    'members', coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'full_name',p.full_name,'role',p.role,'avatar_url',p.avatar_url))
      from public.space_members m join public.profiles p on p.id=m.profile_id
      where m.space_id=s.id and (public.current_role()='admin' or (p.active and p.archived_at is null))), '[]'::jsonb),
    'folders', coalesce((select jsonb_agg(f order by f.name) from public.space_folders f where f.space_id=s.id),'[]'::jsonb),
    'lists', coalesce((select jsonb_agg(l order by l.name) from public.space_lists l where l.space_id=s.id),'[]'::jsonb))
  from public.spaces s where public.can_read_space(s.id) order by s.name,s.id
$$;

create function public.workspace_read_tickets(target uuid default null, space_scope uuid default null)
returns setof jsonb language sql stable security definer set search_path = '' as $$
  select to_jsonb(t) || jsonb_build_object(
    'requester_email',case when public.can_read_ticket(t.id) then t.requester_email else '' end,
    'space_name',s.name,'space_permission',s.permission,'space_archived',s.archived_at is not null,
    'space_visible',s.archived_at is null and public.can_read_space(s.id),
    'assignees',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.full_name,'avatar_url',p.avatar_url) order by a.created_at,a.id)
      from public.ticket_assignments a join public.profiles p on p.id=a.assignee_id
      where a.ticket_id=t.id and a.effective_from is not null and a.ended_at is null),
      case when t.assignee_id is not null then jsonb_build_array(jsonb_build_object('id',t.assignee_id,'name',t.assignee_name)) else '[]'::jsonb end))
  from public.tickets t left join public.spaces s on s.id=t.space_id
  where (target is null or t.id=target) and (
    (space_scope is null and public.can_read_ticket(t.id)) or
    (t.kind='group' and t.space_id=space_scope and t.archived_at is null
      and s.archived_at is null and public.can_read_space(s.id))
  ) order by t.created_at desc,t.id
$$;

-- Uploads are staged under the actor's ID, and Staff also supply the assigned ticket ID.
create function public.workspace_can_stage(path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select split_part(path,'/',1)=auth.uid()::text and (
    (public.current_role()='admin' and array_length(string_to_array(path,'/'),1)=2)
    or (public.current_role()='staff' and array_length(string_to_array(path,'/'),1)=3 and exists (
      select 1 from public.tickets t left join public.spaces s on s.id=t.space_id
      where t.id::text=split_part(path,'/',2) and t.workflow_version='workspace' and t.archived_at is null
        and t.status in ('Assigned','On Hold') and public.can_read_ticket(t.id)
        and (t.kind='individual' or (s.archived_at is null and s.permission in ('edit','full-edit')))
    )))
$$;
create policy workspace_stage_upload on storage.objects for insert to authenticated
  with check (bucket_id='ticket-attachments' and public.workspace_can_stage(name));
create policy workspace_read_staged_upload on storage.objects for select to authenticated
  using (bucket_id='ticket-attachments' and public.current_role() in ('admin','staff')
    and split_part(name,'/',1)=auth.uid()::text and not public.is_linked_attachment(name));
create policy workspace_remove_staged_upload on storage.objects for delete to authenticated
  using (bucket_id='ticket-attachments' and public.current_role() in ('admin','staff')
    and split_part(name,'/',1)=auth.uid()::text and not public.is_linked_attachment(name));
update storage.buckets set allowed_mime_types=array[
  'application/pdf','image/png','image/jpeg','image/webp','text/plain','text/csv','application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.oasis.opendocument.text','application/vnd.oasis.opendocument.spreadsheet',
  'application/octet-stream'
] where id='ticket-attachments';

create function public.workspace_link_uploads(target uuid, files jsonb, review_event uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare actor public.profiles := public.require_actor(array['admin','staff']); file jsonb; object_name text;
begin
  if jsonb_typeof(files) <> 'array' then raise exception 'Invalid attachments'; end if;
  for file in select value from jsonb_array_elements(files) loop
    object_name := file->>'path';
    if split_part(object_name,'/',1) is distinct from actor.id::text
      or (actor.role='staff' and (review_event is null or split_part(object_name,'/',2) is distinct from target::text))
      or not exists (select 1 from storage.objects o where o.bucket_id='ticket-attachments' and o.name=object_name)
      or coalesce(char_length(btrim(file->>'name')),0) not between 1 and 255
    then raise exception 'Attachment is unavailable'; end if;
    insert into public.ticket_attachments(ticket_id, uploaded_by, object_path, filename, review_history_id)
      values(target, actor.id, object_name, file->>'name', review_event);
  end loop;
end $$;

create function public.workspace_create_with_files(title text, body text, category uuid, importance public.ticket_priority,
  ticket_kind text, space uuid, list uuid, owners uuid[], due_on date, due_time time, labels text[], files jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare target uuid;
begin
  target := public.workspace_create_ticket(title,body,category,importance,ticket_kind,space,list,owners,due_on,due_time,labels);
  perform public.workspace_link_uploads(target,files);
  return target;
end $$;

create function public.workspace_submit_for_review(target uuid, remarks text, files jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare actor public.profiles := public.require_actor(array['staff']); event_id uuid;
begin
  perform public.workspace_change_status(target,'In Progress',remarks);
  select id into strict event_id from public.ticket_status_history
    where ticket_id=target and new_status='In Progress' and changed_by=actor.id and created_at=now();
  perform public.workspace_link_uploads(target,files,event_id);
end $$;

revoke execute on function public.workspace_link_uploads(uuid,jsonb,uuid) from public,anon,authenticated;
revoke execute on function public.workspace_set_availability(text),public.workspace_availability(),public.workspace_spaces(),
  public.workspace_read_tickets(uuid,uuid),public.workspace_can_stage(text),public.workspace_submit_for_review(uuid,text,jsonb),
  public.workspace_create_with_files(text,text,uuid,public.ticket_priority,text,uuid,uuid,uuid[],date,time,text[],jsonb)
  from public,anon,authenticated;
grant execute on function public.workspace_set_availability(text),public.workspace_availability(),public.workspace_spaces(),
  public.workspace_read_tickets(uuid,uuid),public.workspace_can_stage(text),public.workspace_submit_for_review(uuid,text,jsonb),
  public.workspace_create_with_files(text,text,uuid,public.ticket_priority,text,uuid,uuid,uuid[],date,time,text[],jsonb)
  to authenticated;
